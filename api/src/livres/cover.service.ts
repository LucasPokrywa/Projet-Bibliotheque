import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  GatewayTimeoutException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { SessionIdentity } from '../auth/auth.service.js';
import { DatabaseService } from '../database.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { ConfirmCoverDto } from './dto/confirm-cover.dto.js';
import type { CoverMatchDto } from './dto/cover-match.dto.js';
import type { CoverResultDto } from './dto/cover-result.dto.js';
import type { CoverTextDto } from './dto/cover-text.dto.js';
import type { CoverTimingsDto } from './dto/cover-timings.dto.js';

export const MAX_COVER_BYTES = 3 * 1024 * 1024;
const script = fileURLToPath(
  new URL('../../python_script/cover_recognition.py', import.meta.url),
);
const audience = 'bibliotheque-cover-confirmation';
type Recognition = Pick<CoverResultDto, 'title' | 'authors' | 'verified'>;
type TimedRecognition = Recognition & { timings: CoverTimingsDto };

function isDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isCoverTimings(value: unknown): value is CoverTimingsDto {
  if (!value || typeof value !== 'object') return false;
  const { imageToTextMs, googleBooksMs } = value as Partial<CoverTimingsDto>;
  return (imageToTextMs === null || isDuration(imageToTextMs)) &&
    (googleBooksMs === null || isDuration(googleBooksMs));
}

function isRecognition(value: unknown): value is Recognition {
  if (!value || typeof value !== 'object') return false;
  const { title, authors, verified } = value as Partial<Recognition>;
  return (
    typeof title === 'string' &&
    title.trim().length > 0 &&
    title.length <= 255 &&
    Array.isArray(authors) &&
    authors.length > 0 &&
    authors.every(
      (author: unknown) =>
        typeof author === 'string' && author.trim().length > 0,
    ) &&
    authors.join(', ').length <= 255 &&
    typeof verified === 'boolean'
  );
}

@Injectable()
export class CoverService {
  private running = 0;

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async recognize(
    image: Buffer,
    session: SessionIdentity,
  ): Promise<CoverResultDto> {
    if (!image?.length)
      throw new BadRequestException('Une photo de couverture est requise.');
    const jpeg = image.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
    const png = image
      .subarray(0, 8)
      .equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    if (!jpeg && !png)
      throw new UnsupportedMediaTypeException(
        'Utilisez une image JPEG ou PNG.',
      );
    const result = await this.analyze(image, 'image');
    return this.createProposal(result, session);
  }

  async recognizeText(dto: CoverTextDto, session: SessionIdentity): Promise<CoverResultDto | null> {
    let result: TimedRecognition;
    try {
      result = await this.analyze(Buffer.from(JSON.stringify(dto)), 'text');
    } catch (error) {
      if (error instanceof UnprocessableEntityException) return null;
      throw error;
    }
    return this.createProposal(result, session);
  }

  private async analyze(input: Buffer, mode: 'image' | 'text'): Promise<TimedRecognition> {
    if (this.running >= 2)
      throw new ServiceUnavailableException(
        'Trop de couvertures sont analysées simultanément.',
      );

    this.running++;
    try {
      return await this.runPython(input, mode);
    } finally {
      this.running--;
    }

  }

  private async createProposal(result: TimedRecognition, session: SessionIdentity): Promise<CoverResultDto> {
    const { timings, ...book } = result;
    const existing = await this.findMatches(this.db, book);
    const confirmation = await new SignJWT({ ...book, sid: session.sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setAudience(audience)
      .setSubject(String(session.userId))
      .setExpirationTime('15m')
      .sign(this.signingKey());
    return { ...book, timings, existing, confirmation };
  }

  async confirm(dto: ConfirmCoverDto, session: SessionIdentity) {
    let book: Recognition;
    try {
      const { payload } = await jwtVerify(dto.confirmation, this.signingKey(), {
        algorithms: ['HS256'],
        audience,
        subject: String(session.userId),
        requiredClaims: ['exp', 'sid'],
      });
      if (payload.sid !== session.sessionId || !isRecognition(payload))
        throw new Error('Invalid confirmation');
      book = payload;
    } catch {
      throw new BadRequestException(
        'Cette proposition est invalide ou expirée. Reprenez la photo.',
      );
    }

    return this.db.$transaction(async (tx) => {
      // Sérialise la vérification et l’insertion, y compris face aux insertions ISBN.
      await tx.$executeRaw`LOCK TABLE livres IN SHARE ROW EXCLUSIVE MODE`;
      const matches = await this.findMatches(tx, book, dto.livre_id);
      if (dto.livre_id !== undefined && matches.length === 0) {
        throw new ConflictException(
          'Cette fiche a changé. Reprenez la photo pour choisir une fiche.',
        );
      }
      if (
        dto.livre_id === undefined &&
        matches.length &&
        matches[0].isbn !== null
      ) {
        throw new ConflictException(
          'Une fiche existe déjà. Reprenez la photo pour la sélectionner.',
        );
      }
      const livre =
        matches[0] ??
        (await tx.livres.create({
          data: {
            titre: book.title,
            auteur: book.authors.join(', '),
            isbn: null,
          },
          select: { id: true },
        }));
      await tx.bibliotheque.upsert({
        where: {
          utilisateur_id_livre_id: {
            utilisateur_id: session.userId,
            livre_id: livre.id,
          },
        },
        create: { utilisateur_id: session.userId, livre_id: livre.id },
        update: {},
      });
      return { id: livre.id };
    });
  }

  private signingKey() {
    const secret = process.env.JWT_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32)
      throw new Error('JWT_SECRET invalide');
    return Buffer.from(secret);
  }

  findMatches(
    db: Prisma.TransactionClient,
    book: Pick<Recognition, 'title' | 'authors'>,
    id?: number,
  ) {
    return db.$queryRaw<CoverMatchDto[]>`
      SELECT id, isbn FROM livres
      WHERE (${id ?? null}::integer IS NULL OR id = ${id ?? null}::integer)
        AND regexp_replace(normalize(lower(titre), NFD), '[^[:alnum:]]', '', 'g') =
            regexp_replace(normalize(lower(${book.title}), NFD), '[^[:alnum:]]', '', 'g')
        AND regexp_replace(normalize(lower(auteur), NFD), '[^[:alnum:]]', '', 'g') =
            regexp_replace(normalize(lower(${book.authors.join(', ')}), NFD), '[^[:alnum:]]', '', 'g')
      ORDER BY isbn IS NOT NULL, id LIMIT 10
    `;
  }

  private runPython(input: Buffer, mode: 'image' | 'text'): Promise<TimedRecognition> {
    return new Promise((resolve, reject) => {
      const child = execFile(
        process.env.PYTHON_BIN || 'python3',
        mode === 'text' ? [script, '--ocr-text'] : [script],
        {
          timeout: mode === 'text' ? 5_000 : 28_000,
          killSignal: 'SIGKILL',
          maxBuffer: 16 * 1024,
          env: {
            PATH: process.env.PATH,
            GEMINI_API_KEY: process.env.GEMINI_API_KEY,
            GEMINI_MODEL: process.env.GEMINI_MODEL,
            GOOGLE_BOOKS_API_KEY: process.env.GOOGLE_BOOKS_API_KEY,
            PYTHONDONTWRITEBYTECODE: '1',
            PYTHONIOENCODING: 'utf-8',
          },
        },
        (error, stdout) => {
          if (error) {
            if (error.killed || error.code === 5)
              return reject(
                new GatewayTimeoutException(
                  'La reconnaissance a pris trop de temps.',
                ),
              );
            if (error.code === 2)
              return reject(
                new BadRequestException(
                  'La photo est illisible ou ses dimensions sont trop grandes.',
                ),
              );
            if (error.code === 3)
              return reject(
                new UnprocessableEntityException(
                  'Titre ou auteurs illisibles. Essayez une photo plus nette.',
                ),
              );
            if (error.code === 4)
              return reject(
                new ServiceUnavailableException(
                  'La reconnaissance de couverture est temporairement indisponible.',
                ),
              );
            return reject(
              new BadGatewayException(
                'La reconnaissance de couverture a échoué.',
              ),
            );
          }
          try {
            const parsed: unknown = JSON.parse(stdout);
            if (!isRecognition(parsed) || !('timings' in parsed) || !isCoverTimings(parsed.timings)) {
              throw new Error('Invalid recognition');
            }
            const { title, authors, verified, timings } = parsed;
            resolve({ title, authors, verified, timings });
          } catch {
            reject(
              new BadGatewayException('Réponse de reconnaissance invalide.'),
            );
          }
        },
      );
      // Le script peut terminer avant d’avoir lu l’image. execFile traite son code de sortie.
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(input);
    });
  }
}

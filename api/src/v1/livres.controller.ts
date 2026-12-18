import { Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse } from '@nestjs/swagger';
import { ExternalService } from '../livres/external.service.js';
import { SearchDto, SearchResultDto, ConfirmEditionDto } from '../livres/dto/external.dto.js';
import {
  ApiUnprocessableEntityResponse,
  ApiGatewayTimeoutResponse,
  ApiBadGatewayResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfirmCoverDto } from '../livres/dto/confirm-cover.dto.js';
import { CoverResultDto } from '../livres/dto/cover-result.dto.js';
import { CoverTextDto } from '../livres/dto/cover-text.dto.js';
import { CoverTextResultDto } from '../livres/dto/cover-text-result.dto.js';
import { CoverService, MAX_COVER_BYTES } from '../livres/cover.service.js';
import { IsbnDto } from '../livres/dto/isbn.dto.js';
import { IsbnResultDto } from '../livres/dto/isbn-result.dto.js';
import { IsbnScanResultDto } from '../livres/dto/isbn-scan-result.dto.js';
import { IsbnService } from '../livres/isbn.service.js';
import {
  ApiTags,
  ApiBody,
  ApiConsumes,
  ApiParam,
  ApiOperation,
  ApiCookieAuth,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiNotFoundResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { LivreResponseDto } from '../livres/dto/livre-response.dto.js';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard, CurrentSession } from '../auth/auth.guard.js';
import type { SessionIdentity } from '../auth/auth.service.js';
import { LivresService } from '../livres/livres.service.js';

@ApiTags('Livres')
@ApiBadRequestResponse({ description: 'Données ou paramètres invalides' })
@ApiTooManyRequestsResponse({ description: 'Trop de requêtes' })
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Jeton absent, invalide ou expiré' })
@Controller('v1/livres')
@UseGuards(AuthGuard)
export class LivresController {
  @Get('search/external')
  @ApiOperation({ summary: 'Rechercher par titre sur Google Books (10 éditions par page)' })
  @ApiOkResponse({ type: SearchResultDto })
  @ApiTooManyRequestsResponse({ description: 'Limite de requêtes ou quota Google Books atteint' })
  @ApiServiceUnavailableResponse({ description: 'Google Books indisponible' })
  searchExternal(@Query() query: SearchDto) {
    return this.external.search(query);
  }

  @Post('search/external/confirm')
  @ApiOperation({ summary: 'Ajouter une édition après vérification' })
  @ApiCreatedResponse({ schema: { type: 'object', properties: { id: { type: 'integer' } } } })
  @ApiConflictResponse({ description: 'Livre déjà ajouté ou édition sans ISBN à préciser ou confirmer' })
  confirmEdition(@CurrentSession() session: SessionIdentity, @Body() dto: ConfirmEditionDto) {
    return this.external.confirm(session.userId, dto);
  }

  constructor(
    @Inject(ExternalService) private readonly external: ExternalService,
    @Inject(LivresService) private readonly livres: LivresService,
    @Inject(IsbnService) private readonly isbn: IsbnService,
    @Inject(CoverService) private readonly cover: CoverService,
  ) {}

  @ApiOperation({ summary: 'Lister les 100 premiers livres du catalogue' })
  @ApiOkResponse({ type: LivreResponseDto, isArray: true })
  @Get()
  list() {
    return this.livres.list();
  }

  @ApiOperation({ summary: 'Consulter un livre' })
  @ApiOkResponse({ type: LivreResponseDto })
  @ApiNotFoundResponse({ description: 'Livre introuvable' })
  @Get(':id')
  find(@Param('id', ParseIntPipe) id: number) {
    return this.livres.findById(id);
  }

  @Get('isbn/:isbn')
  @ApiParam({
    name: 'isbn',
    type: String,
    example: '9782070612758',
    description: 'ISBN-13 valide ou ISBN-10 valide converti en ISBN-13. Espaces et tirets acceptés.',
  })
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Rechercher un livre par ISBN',
    description:
      'Cherche d’abord en base, puis appelle Python uniquement si le livre est absent. Renvoie title et authors, sans enregistrer de livre en base.',
  })
  @ApiOkResponse({ type: IsbnResultDto })
  @ApiNotFoundResponse({
    description: 'Aucun livre trouvé par le script',
  })
  @ApiBadGatewayResponse({
    description: 'Erreur du programme Python ou de sa réponse',
  })
  @ApiGatewayTimeoutResponse({
    description: 'Délai de recherche dépassé (25 secondes)',
  })
  @ApiServiceUnavailableResponse({
    description: 'Trop de recherches simultanées',
  })
  lookupIsbn(@Param() dto: IsbnDto) {
    return this.isbn.lookup(dto.isbn);
  }

  @Post('isbn')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Rechercher un ISBN et enregistrer le livre au catalogue',
    description:
      'Accepte uniquement le champ isbn. Un ISBN-10 valide est converti en ISBN-13 avant la recherche. Réutilise le livre présent en base, sinon recherche avec Python et enregistre ses informations. Renvoie id, title et authors.',
  })
  @ApiOkResponse({ type: IsbnScanResultDto })
  @ApiNotFoundResponse({ description: 'Livre introuvable' })
  @ApiUnprocessableEntityResponse({
    description: 'Informations incomplètes ou trop volumineuses',
  })
  @ApiBadGatewayResponse({ description: 'Erreur du programme Python' })
  @ApiGatewayTimeoutResponse({ description: 'Délai de recherche dépassé' })
  @ApiServiceUnavailableResponse({
    description: 'Trop de recherches simultanées',
  })
  scan(@Body() dto: IsbnDto) {
    return this.isbn.scan(dto.isbn);
  }

  @Post('cover')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('image', {
    limits: { fileSize: MAX_COVER_BYTES, files: 1, fields: 0, parts: 2 },
  }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['image'], properties: { image: { type: 'string', format: 'binary' } } } })
  @ApiOperation({ summary: 'Reconnaître une couverture sans enregistrer le livre' })
  @ApiOkResponse({ type: CoverResultDto })
  recognizeCover(@UploadedFile() image: { buffer: Buffer } | undefined, @CurrentSession() session: SessionIdentity) {
    return this.cover.recognize(image?.buffer ?? Buffer.alloc(0), session);
  }

  @Post('cover/text')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Vérifier le texte lu sur une couverture', description: 'Renvoie match: null si le titre et les auteurs ne peuvent pas être confirmés.' })
  @ApiOkResponse({ type: CoverTextResultDto })
  async recognizeCoverText(@Body() dto: CoverTextDto, @CurrentSession() session: SessionIdentity): Promise<CoverTextResultDto> {
    return { match: await this.cover.recognizeText(dto, session) };
  }

  @Post('cover/confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Confirmer un livre reconnu et l’ajouter à sa bibliothèque' })
  @ApiOkResponse({ schema: { type: 'object', properties: { id: { type: 'integer' } } } })
  confirmCover(@Body() dto: ConfirmCoverDto, @CurrentSession() session: SessionIdentity) {
    return this.cover.confirm(dto, session);
  }
}

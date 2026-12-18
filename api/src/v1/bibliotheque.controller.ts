import { SearchDto } from '../bibliotheque/dto/search.dto.js';
import {
  ApiTags,
  ApiOperation,
  ApiCookieAuth,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { BibliothequeResponseDto } from '../bibliotheque/dto/bibliotheque-response.dto.js';
import { BibliothequeLivreResponseDto } from '../bibliotheque/dto/bibliotheque-livre-response.dto.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, CurrentSession } from '../auth/auth.guard.js';
import type { SessionIdentity } from '../auth/auth.service.js';
import { AddLivreDto } from '../bibliotheque/dto/add-livre.dto.js';
import { LectureDto } from '../bibliotheque/dto/lecture.dto.js';
import { BibliothequeService } from '../bibliotheque/bibliotheque.service.js';

@ApiTags('Bibliothèque')
@ApiBadRequestResponse({ description: 'Données ou paramètres invalides' })
@ApiTooManyRequestsResponse({ description: 'Trop de requêtes' })
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Jeton absent, invalide ou expiré' })
@Controller('v1/bibliotheque')
@UseGuards(AuthGuard)
export class BibliothequeController {
  constructor(
    @Inject(BibliothequeService)
    private readonly bibliotheque: BibliothequeService,
  ) {}

  @ApiOperation({ summary: 'Consulter sa bibliothèque personnelle' })
  @ApiOkResponse({ type: BibliothequeLivreResponseDto, isArray: true })
  @Get()
  list(@CurrentSession() session: SessionIdentity) {
    return this.bibliotheque.list(session.userId);
  }

  @ApiOperation({
    summary: 'Rechercher par titre dans sa bibliothèque',
    description: 'Au plus 20 livres par pertinence. Recherche approximative dès 3 caractères. Une recherche vide renvoie [].',
  })
  @ApiOkResponse({ type: BibliothequeLivreResponseDto, isArray: true })
  @Get('search')
  search(@CurrentSession() session: SessionIdentity, @Query() dto: SearchDto) {
    return this.bibliotheque.search(session.userId, dto.q);
  }

  @ApiOperation({ summary: 'Ajouter un livre à sa bibliothèque' })
  @ApiCreatedResponse({ type: BibliothequeResponseDto })
  @ApiConflictResponse({ description: 'Livre déjà dans votre bibliothèque' })
  @ApiNotFoundResponse({ description: 'Livre introuvable' })
  @Post()
  add(@CurrentSession() session: SessionIdentity, @Body() dto: AddLivreDto) {
    return this.bibliotheque.add(session.userId, dto.livre_id);
  }

  @ApiOperation({ summary: 'Marquer un livre comme lu ou non lu' })
  @ApiOkResponse({ type: BibliothequeResponseDto })
  @ApiNotFoundResponse({ description: 'Livre absent de votre bibliothèque' })
  @Patch(':livreId')
  setRead(
    @CurrentSession() session: SessionIdentity,
    @Param('livreId', ParseIntPipe) livreId: number,
    @Body() dto: LectureDto,
  ) {
    return this.bibliotheque.setRead(session.userId, livreId, dto.lu);
  }

  @ApiOperation({ summary: 'Retirer un livre de sa bibliothèque' })
  @ApiNoContentResponse({ description: 'Livre retiré de votre bibliothèque' })
  @ApiNotFoundResponse({ description: 'Livre absent de votre bibliothèque' })
  @Delete(':livreId')
  @HttpCode(204)
  remove(
    @CurrentSession() session: SessionIdentity,
    @Param('livreId', ParseIntPipe) livreId: number,
  ) {
    return this.bibliotheque.remove(session.userId, livreId);
  }
}

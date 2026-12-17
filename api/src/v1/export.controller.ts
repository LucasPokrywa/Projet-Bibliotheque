import { Controller, Get, Header, Inject, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiCookieAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { AdminGuard } from '../auth/admin.guard.js';
import { AuthGuard, CurrentSession } from '../auth/auth.guard.js';
import type { SessionIdentity } from '../auth/auth.service.js';
import { ExportService } from '../export.service.js';

@ApiTags('Export des données')
@ApiCookieAuth()
@ApiOkResponse({ description: 'Fichier UTF-8', content: {
  'application/json': { schema: { type: 'array', items: { type: 'object' } } },
  'text/csv': { schema: { type: 'string', format: 'binary' } },
} })
@ApiUnauthorizedResponse({ description: 'Session requise' })
@ApiBadRequestResponse({ description: 'Table ou format invalide' })
@ApiTooManyRequestsResponse({ description: 'Un seul export par heure et par compte', headers: {
  'Retry-After': { description: 'Temps d’attente en secondes', schema: { type: 'integer' } },
} })
@Controller('v1')
@UseGuards(AuthGuard)
export class ExportController {
  constructor(@Inject(ExportService) private readonly service: ExportService) {}

  @Get('bibliotheque/export')
  @ApiQuery({ name: 'format', enum: ['json', 'csv'], required: true })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Exporter sa bibliothèque avec les métadonnées des livres' })
  personal(@CurrentSession() session: SessionIdentity, @Query('format') format: string) {
    return this.service.personal(session.userId, format);
  }

  @Get('admin/export/:table')
  @UseGuards(AdminGuard)
  @ApiQuery({ name: 'format', enum: ['json', 'csv'], required: true })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Exporter une table complète' })
  @ApiParam({ name: 'table', enum: ['livres', 'bibliotheque', 'utilisateurs'] })
  @ApiForbiddenResponse({ description: 'Droits administrateur requis' })
  table(@CurrentSession() session: SessionIdentity, @Param('table') table: string, @Query('format') format: string) {
    return this.service.table(session.userId, table, format);
  }
}

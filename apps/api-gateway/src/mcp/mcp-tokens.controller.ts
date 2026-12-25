import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';
import { AuthUser, CurrentUser } from '@app/common';
import { RevealedSecret } from '../projects/projects.service';
import { McpTokensService, McpTokenView } from './mcp-tokens.service';

export class CreateMcpTokenDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 60)
  @Matches(/^\P{Cc}*$/u, { message: 'name must be plain text' })
  name: string;
}

@Controller('projects/:projectId/mcp-tokens')
export class McpTokensController {
  constructor(private readonly tokens: McpTokensService) {}

  /** Lists the project's MCP tokens. */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<McpTokenView[]> {
    return this.tokens.list(user, projectId);
  }

  /** Creates a token; the response is the only time it is shown. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateMcpTokenDto,
  ): Promise<{ token: McpTokenView; secret: RevealedSecret }> {
    return this.tokens.create(user, projectId, dto.name);
  }

  /** Revokes a token. */
  @Delete(':tokenId')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('tokenId', ParseUUIDPipe) tokenId: string,
  ): Promise<void> {
    return this.tokens.revoke(user, projectId, tokenId);
  }
}

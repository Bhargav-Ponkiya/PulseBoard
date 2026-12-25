import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import {
  AuthUser,
  clientIp,
  CurrentUser,
  DemoAllowed,
  Public,
  VisitorRequest,
} from '@app/common';
import {
  DemoService,
  DemoSession,
  DemoStatus,
  SimulationTicket,
} from './demo.service';

@Controller('demo')
export class DemoController {
  constructor(private readonly demo: DemoService) {}

  /** Whether the demo is available, and when it was last reset. */
  @Public()
  @Get('status')
  status(): Promise<DemoStatus> {
    return this.demo.status();
  }

  /** Starts a read-only demo session (no sign-up). */
  @Public()
  @Post('session')
  @HttpCode(HttpStatus.OK)
  session(@Req() req: Request): Promise<DemoSession> {
    return this.demo.session(clientIp(req));
  }

  /** Simulates an incident in the demo workspace. */
  @DemoAllowed()
  @Post('simulate')
  @HttpCode(HttpStatus.ACCEPTED)
  simulate(
    @CurrentUser() user: AuthUser,
    @Req() req: VisitorRequest,
  ): Promise<SimulationTicket> {
    return this.demo.simulate(user, clientIp(req), req.visitorCountry ?? null);
  }
}

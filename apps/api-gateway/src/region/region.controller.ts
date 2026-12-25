import { Controller, Get, Header, Req } from '@nestjs/common';
import {
  Public,
  RegionGate,
  regionNotice,
  RegionVerdict,
  VisitorRequest,
} from '@app/common';

export interface RegionView extends RegionVerdict {
  /** One plain line for the visitor when AI is off, otherwise null. */
  notice: string | null;
}

@Controller('region')
export class RegionController {
  constructor(private readonly gate: RegionGate) {}

  /** Whether AI features are available where this visitor is, and why not. */
  @Public()
  @Get()
  @Header('Cache-Control', 'no-store')
  region(@Req() req: VisitorRequest): RegionView {
    const verdict = this.gate.forRequest(req);
    return { ...verdict, notice: regionNotice(verdict) };
  }
}

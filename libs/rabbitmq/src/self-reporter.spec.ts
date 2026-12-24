import { ConfigService } from '@nestjs/config';
import { EventPublisher } from './event-publisher.service';
import { SelfReporter } from './self-reporter.service';

const SELF = '7f1d2c3b-0000-4000-8000-000000000001';

function setup(projectId?: string) {
  const publish = jest.fn().mockResolvedValue(undefined);
  const reporter = new SelfReporter(
    new ConfigService({ SELF_PROJECT_ID: projectId }),
    { publish, source: 'alert-service' } as unknown as EventPublisher,
  );
  return { reporter, publish };
}

describe('SelfReporter', () => {
  it('does nothing unless a project is configured', () => {
    const { reporter, publish } = setup();
    reporter.report('boom');
    reporter.reportDeadLetter('q', 'bad', null);
    expect(publish).not.toHaveBeenCalled();
  });

  it("records errors as the service's own logs", () => {
    const { reporter, publish } = setup(SELF);
    reporter.report('boom', 'at x.ts:1');
    expect(publish).toHaveBeenCalledWith(
      'log.received',
      expect.objectContaining({
        projectId: SELF,
        logs: [
          expect.objectContaining({
            service: 'alert-service',
            level: 'error',
            message: 'boom',
            metadata: { stack: 'at x.ts:1' },
          }),
        ],
      }),
    );
  });

  it('never reports a dead letter that came from its own project', () => {
    const { reporter, publish } = setup(SELF);
    reporter.reportDeadLetter('q', 'bad', { payload: { projectId: SELF } });
    expect(publish).not.toHaveBeenCalled();
    reporter.reportDeadLetter('q', 'bad', { payload: { projectId: 'other' } });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('caps an error storm', () => {
    const { reporter, publish } = setup(SELF);
    for (let i = 0; i < 100; i++) reporter.report('boom');
    expect(publish).toHaveBeenCalledTimes(30);
  });

  it('survives a broker that is down', async () => {
    const { reporter, publish } = setup(SELF);
    publish.mockRejectedValue(new Error('no broker'));
    reporter.report('boom');
    await new Promise(setImmediate);
    expect(publish).toHaveBeenCalledTimes(1);
  });
});

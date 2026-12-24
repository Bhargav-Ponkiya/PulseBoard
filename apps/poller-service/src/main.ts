import { closeOnSignal } from '@app/common';
import { bootstrapPoller } from './bootstrap';

async function main(): Promise<void> {
  closeOnSignal([{ name: 'poller-service', app: await bootstrapPoller() }]);
}

void main();

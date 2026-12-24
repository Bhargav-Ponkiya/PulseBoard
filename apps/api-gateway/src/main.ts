import { closeOnSignal } from '@app/common';
import { bootstrapGateway } from './bootstrap';

async function main(): Promise<void> {
  closeOnSignal([{ name: 'api-gateway', app: await bootstrapGateway() }]);
}

void main();

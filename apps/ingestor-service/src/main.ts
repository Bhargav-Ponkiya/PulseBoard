import { closeOnSignal } from '@app/common';
import { bootstrapIngestor } from './bootstrap';

async function main(): Promise<void> {
  closeOnSignal([{ name: 'ingestor-service', app: await bootstrapIngestor() }]);
}

void main();

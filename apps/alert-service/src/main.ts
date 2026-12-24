import { closeOnSignal } from '@app/common';
import { bootstrapAlert } from './bootstrap';

async function main(): Promise<void> {
  closeOnSignal([{ name: 'alert-service', app: await bootstrapAlert() }]);
}

void main();

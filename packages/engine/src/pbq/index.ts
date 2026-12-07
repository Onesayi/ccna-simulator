import { infrastructurePbqs } from './bank/infrastructure';
import { operationsPbqs } from './bank/operations';
import { routingPbqs } from './bank/routing';
import { securityPbqs } from './bank/security';
import { switchingPbqs } from './bank/switching';
import type { Pbq } from './types';

export * from './types';
export * from './attempt';
export * from './progress';

/** Every performance-based question, written for this project from the CCNA 200-301 v2.0 topics. */
export const PBQ_BANK: Pbq[] = [...infrastructurePbqs, ...switchingPbqs, ...routingPbqs, ...securityPbqs, ...operationsPbqs];

export function findPbq(id: string): Pbq | undefined {
  return PBQ_BANK.find((q) => q.id === id);
}

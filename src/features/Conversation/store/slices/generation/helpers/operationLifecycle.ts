import { useChatStore } from '@/store/chat';
import { operationSelectors } from '@/store/chat/slices/operation/selectors';

import { type ConversationContext } from '../../../types';

export interface StartRegenerateOperationParams {
  context: ConversationContext;
  messageId: string;
}

export interface OperationLifecycle {
  isMessageProcessing(messageId: string): boolean;
  startRegenerateOperation(params: StartRegenerateOperationParams): { operationId: string };
  completeOperation(operationId: string): void;
  failOperation(operationId: string, error: Error): void;
}

export class OperationLifecycleImpl implements OperationLifecycle {
  private chatStore: ReturnType<typeof useChatStore.getState>;

  constructor() {
    this.chatStore = useChatStore.getState();
  }

  isMessageProcessing(messageId: string): boolean {
    return operationSelectors.isMessageProcessing(messageId)(this.chatStore);
  }

  startRegenerateOperation(params: StartRegenerateOperationParams): { operationId: string } {
    return this.chatStore.startOperation({
      context: { ...params.context, messageId: params.messageId },
      type: 'regenerate',
    });
  }

  completeOperation(operationId: string): void {
    this.chatStore.completeOperation(operationId);
  }

  failOperation(operationId: string, error: Error): void {
    this.chatStore.failOperation(operationId, {
      message: error.message,
      type: 'RegenerateError',
    });
  }
}

export const createOperationLifecycle = (): OperationLifecycle => {
  return new OperationLifecycleImpl();
};

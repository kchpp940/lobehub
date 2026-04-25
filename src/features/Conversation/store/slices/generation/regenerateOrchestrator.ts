import { type UIChatMessage } from '@lobechat/types';

import { useChatStore } from '@/store/chat';

import { type ConversationContext, type ConversationHooks } from '../../../types';
import {
  type AgentExecutor,
  type BranchManager,
  type OperationLifecycle,
  createAgentExecutor,
  createBranchManager,
  createOperationLifecycle,
} from './helpers';

export interface OrchestrateRegenerateParams {
  messageId: string;
  context: ConversationContext;
  hooks?: Partial<ConversationHooks>;
  displayMessages: UIChatMessage[];
  dbMessages: UIChatMessage[];
}

export interface OrchestrateRegenerateResult {
  shouldProceed: boolean;
  operationId?: string;
}

export interface OrchestrateDelAndRegenerateParams {
  assistantMessageId: string;
  context: ConversationContext;
  displayMessages: UIChatMessage[];
  regenerateUserMessage: (userId: string) => Promise<void>;
}

export interface OrchestrateDelAndRegenerateResult {
  shouldProceed: boolean;
  operationId?: string;
}

export class RegenerateOrchestrator {
  private operationLifecycle: OperationLifecycle;
  private branchManager: BranchManager;
  private agentExecutor: AgentExecutor;

  constructor(
    operationLifecycle?: OperationLifecycle,
    branchManager?: BranchManager,
    agentExecutor?: AgentExecutor,
  ) {
    this.operationLifecycle = operationLifecycle ?? createOperationLifecycle();
    this.branchManager = branchManager ?? createBranchManager();
    this.agentExecutor = agentExecutor ?? createAgentExecutor();
  }

  async orchestrateRegenerateUserMessage(
    params: OrchestrateRegenerateParams,
  ): Promise<OrchestrateRegenerateResult> {
    const { messageId, context, hooks, displayMessages, dbMessages } = params;

    if (this.operationLifecycle.isMessageProcessing(messageId)) {
      return { shouldProceed: false };
    }

    const { operationId } = this.operationLifecycle.startRegenerateOperation({
      context,
      messageId,
    });

    try {
      const currentIndex = displayMessages.findIndex((c) => c.id === messageId);
      const message = displayMessages[currentIndex];

      if (!message) {
        this.operationLifecycle.completeOperation(operationId);
        return { shouldProceed: false, operationId };
      }

      const initialContext = this.agentExecutor.buildRetryInitialContext({
        editorData: message.editorData,
      });

      const contextMessages = displayMessages.slice(0, currentIndex + 1);
      if (contextMessages.length <= 0) {
        this.operationLifecycle.completeOperation(operationId);
        return { shouldProceed: false, operationId };
      }

      const shouldProceed = await this.agentExecutor.executeBeforeRegenerateHook({
        messageId,
        hooks,
      });
      if (!shouldProceed) {
        this.operationLifecycle.completeOperation(operationId);
        return { shouldProceed: false, operationId };
      }

      const nextBranchIndex = this.branchManager.calculateNextBranchIndex(
        messageId,
        dbMessages,
      );
      await this.branchManager.switchToBranch(messageId, nextBranchIndex, operationId);

      if (this.agentExecutor.isGatewayModeEnabled()) {
        await this.agentExecutor.executeGatewayAgent({
          context,
          message,
          operationId,
          hooks,
        });
        return { shouldProceed: true, operationId };
      }

      await this.agentExecutor.executeClientAgent({
        context,
        contextMessages,
        initialContext,
        operationId,
        messageId,
      });

      this.operationLifecycle.completeOperation(operationId);
      await this.agentExecutor.executeRegenerateCompleteHook({
        messageId,
        hooks,
      });

      return { shouldProceed: true, operationId };
    } catch (error) {
      this.operationLifecycle.failOperation(operationId, error as Error);
      throw error;
    }
  }

  async orchestrateDelAndRegenerateMessage(
    params: OrchestrateDelAndRegenerateParams,
  ): Promise<OrchestrateDelAndRegenerateResult> {
    const { assistantMessageId, context, displayMessages, regenerateUserMessage } = params;

    const currentMessage = displayMessages.find((c) => c.id === assistantMessageId);
    if (!currentMessage) {
      return { shouldProceed: false };
    }

    const userId = currentMessage.parentId;
    if (!userId) {
      return { shouldProceed: false };
    }

    const { operationId } = this.operationLifecycle.startRegenerateOperation({
      context,
      messageId: assistantMessageId,
    });

    try {
      const chatStore = useChatStore.getState();
      await chatStore.deleteMessage(assistantMessageId, { operationId });
      await regenerateUserMessage(userId);
      this.operationLifecycle.completeOperation(operationId);

      return { shouldProceed: true, operationId };
    } catch (error) {
      throw error;
    }
  }
}

export const orchestrateRegenerateUserMessage = async (
  params: OrchestrateRegenerateParams,
): Promise<OrchestrateRegenerateResult> => {
  const orchestrator = new RegenerateOrchestrator();
  return orchestrator.orchestrateRegenerateUserMessage(params);
};

export const orchestrateDelAndRegenerateMessage = async (
  params: OrchestrateDelAndRegenerateParams,
): Promise<OrchestrateDelAndRegenerateResult> => {
  const orchestrator = new RegenerateOrchestrator();
  return orchestrator.orchestrateDelAndRegenerateMessage(params);
};

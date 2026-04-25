import { AgentManagementIdentifier } from '@lobechat/builtin-tool-agent-management';
import { type UIChatMessage } from '@lobechat/types';

import { useChatStore } from '@/store/chat';
import {
  parseMentionedAgentsFromEditorData,
  parseSelectedSkillsFromEditorData,
  parseSelectedToolsFromEditorData,
} from '@/store/chat/slices/aiChat/actions/commandBus';

import { type ConversationContext, type ConversationHooks } from '../../../types';

export interface BuildRetryInitialContextParams {
  editorData?: Record<string, any> | null;
}

export interface ExecuteGatewayAgentParams {
  context: ConversationContext;
  message: UIChatMessage;
  operationId: string;
  hooks?: Partial<ConversationHooks>;
}

export interface ExecuteClientAgentParams {
  context: ConversationContext;
  contextMessages: UIChatMessage[];
  initialContext?: ReturnType<typeof buildRetryInitialContext>;
  operationId: string;
  messageId: string;
}

export interface ExecuteBeforeRegenerateHookParams {
  messageId: string;
  hooks?: Partial<ConversationHooks>;
}

export interface ExecuteRegenerateCompleteHookParams {
  messageId: string;
  hooks?: Partial<ConversationHooks>;
}

export interface AgentExecutor {
  buildRetryInitialContext(params: BuildRetryInitialContextParams): ReturnType<typeof buildRetryInitialContext>;
  isGatewayModeEnabled(): boolean;
  executeGatewayAgent(params: ExecuteGatewayAgentParams): Promise<void>;
  executeClientAgent(params: ExecuteClientAgentParams): Promise<void>;
  executeBeforeRegenerateHook(params: ExecuteBeforeRegenerateHookParams): Promise<boolean>;
  executeRegenerateCompleteHook(params: ExecuteRegenerateCompleteHookParams): Promise<void>;
}

export const buildRetryInitialContext = (
  params: BuildRetryInitialContextParams,
) => {
  const { editorData } = params;
  const normalizedEditorData = editorData ?? undefined;
  const selectedSkills = parseSelectedSkillsFromEditorData(normalizedEditorData);
  const selectedTools = parseSelectedToolsFromEditorData(normalizedEditorData);
  const mentionedAgents = parseMentionedAgentsFromEditorData(normalizedEditorData);

  const effectiveSelectedTools =
    mentionedAgents.length > 0 &&
    !selectedTools.some((tool) => tool.identifier === AgentManagementIdentifier)
      ? [...selectedTools, { identifier: AgentManagementIdentifier, name: 'Agent Management' }]
      : selectedTools;

  const hasInitialContext =
    effectiveSelectedTools.length > 0 || selectedSkills.length > 0 || mentionedAgents.length > 0;

  if (!hasInitialContext) return undefined;

  return {
    initialContext: {
      ...(selectedSkills.length > 0 ? { selectedSkills } : undefined),
      ...(effectiveSelectedTools.length > 0
        ? { selectedTools: effectiveSelectedTools }
        : undefined),
      ...(mentionedAgents.length > 0 ? { mentionedAgents } : undefined),
    },
    phase: 'init' as const,
  };
};

export class AgentExecutorImpl implements AgentExecutor {
  private chatStore: ReturnType<typeof useChatStore.getState>;

  constructor() {
    this.chatStore = useChatStore.getState();
  }

  buildRetryInitialContext(params: BuildRetryInitialContextParams): ReturnType<typeof buildRetryInitialContext> {
    return buildRetryInitialContext(params);
  }

  isGatewayModeEnabled(): boolean {
    return this.chatStore.isGatewayModeEnabled();
  }

  async executeGatewayAgent(params: ExecuteGatewayAgentParams): Promise<void> {
    const { context, message, operationId, hooks } = params;

    await this.chatStore.executeGatewayAgent({
      context,
      message: message.content,
      onComplete: () => {
        this.chatStore.completeOperation(operationId);
        if (hooks?.onRegenerateComplete) {
          hooks.onRegenerateComplete(params.message.id);
        }
      },
      parentMessageId: params.message.id,
    });
  }

  async executeClientAgent(params: ExecuteClientAgentParams): Promise<void> {
    const { context, contextMessages, initialContext, operationId, messageId } = params;

    await this.chatStore.internal_execAgentRuntime({
      context,
      initialContext,
      messages: contextMessages,
      parentMessageId: messageId,
      parentMessageType: 'user',
      parentOperationId: operationId,
    });
  }

  async executeBeforeRegenerateHook(params: ExecuteBeforeRegenerateHookParams): Promise<boolean> {
    const { messageId, hooks } = params;

    if (hooks?.onBeforeRegenerate) {
      return await hooks.onBeforeRegenerate(messageId);
    }
    return true;
  }

  async executeRegenerateCompleteHook(params: ExecuteRegenerateCompleteHookParams): Promise<void> {
    const { messageId, hooks } = params;

    if (hooks?.onRegenerateComplete) {
      await hooks.onRegenerateComplete(messageId);
    }
  }
}

export const createAgentExecutor = (): AgentExecutor => {
  return new AgentExecutorImpl();
};

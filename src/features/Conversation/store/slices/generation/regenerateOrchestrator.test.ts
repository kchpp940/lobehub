import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';

import { type UIChatMessage } from '@lobechat/types';

import { useChatStore } from '@/store/chat';

import { type ConversationContext, type ConversationHooks } from '../../../types';
import { RegenerateOrchestrator } from './regenerateOrchestrator';
import {
  type AgentExecutor,
  type BranchManager,
  type OperationLifecycle,
} from './helpers';

vi.mock('@/store/chat', () => ({
  useChatStore: {
    getState: vi.fn(),
  },
}));

const createMockOperationLifecycle = (): Mocked<OperationLifecycle> => ({
  isMessageProcessing: vi.fn(),
  startRegenerateOperation: vi.fn().mockReturnValue({ operationId: 'test-op-id' }),
  completeOperation: vi.fn(),
  failOperation: vi.fn(),
});

const createMockBranchManager = (): Mocked<BranchManager> => ({
  calculateNextBranchIndex: vi.fn(),
  switchToBranch: vi.fn(),
});

const createMockAgentExecutor = (): Mocked<AgentExecutor> => ({
  buildRetryInitialContext: vi.fn(),
  isGatewayModeEnabled: vi.fn(),
  executeGatewayAgent: vi.fn(),
  executeClientAgent: vi.fn(),
  executeBeforeRegenerateHook: vi.fn().mockResolvedValue(true),
  executeRegenerateCompleteHook: vi.fn(),
});

type Mocked<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? Mock<(...args: A) => R>
    : T[K];
};

const mockContext: ConversationContext = {
  agentId: 'agent-1',
  topicId: 'topic-1',
  threadId: null,
};

const createTestMessages = (): UIChatMessage[] => [
  { id: 'user-1', role: 'user', content: 'Hello' },
  { id: 'assistant-1', role: 'assistant', content: 'Hi there', parentId: 'user-1' },
];

describe('RegenerateOrchestrator', () => {
  let mockOperationLifecycle: Mocked<OperationLifecycle>;
  let mockBranchManager: Mocked<BranchManager>;
  let mockAgentExecutor: Mocked<AgentExecutor>;
  let mockChatStore: ReturnType<typeof useChatStore.getState>;
  let orchestrator: RegenerateOrchestrator;

  beforeEach(() => {
    vi.clearAllMocks();

    mockOperationLifecycle = createMockOperationLifecycle();
    mockBranchManager = createMockBranchManager();
    mockAgentExecutor = createMockAgentExecutor();

    mockChatStore = {
      deleteMessage: vi.fn().mockResolvedValue(undefined),
    } as any;

    vi.mocked(useChatStore.getState).mockReturnValue(mockChatStore);

    orchestrator = new RegenerateOrchestrator(
      mockOperationLifecycle,
      mockBranchManager,
      mockAgentExecutor,
    );
  });

  describe('orchestrateRegenerateUserMessage', () => {
    describe('operation lifecycle', () => {
      it('should return early if message is already processing', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(true);

        const result = await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(result.shouldProceed).toBe(false);
        expect(mockOperationLifecycle.startRegenerateOperation).not.toHaveBeenCalled();
        expect(mockOperationLifecycle.isMessageProcessing).toHaveBeenCalledWith('user-1');
      });

      it('should start operation before any async hooks to prevent race conditions', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.executeBeforeRegenerateHook.mockImplementation(async () => {
          expect(mockOperationLifecycle.startRegenerateOperation).toHaveBeenCalled();
          return true;
        });

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(mockOperationLifecycle.startRegenerateOperation).toHaveBeenCalledWith({
          context: mockContext,
          messageId: 'user-1',
        });
      });

      it('should complete operation when message is not found', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);

        const result = await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'non-existent',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(result.shouldProceed).toBe(false);
        expect(mockOperationLifecycle.completeOperation).toHaveBeenCalledWith('test-op-id');
      });

      it('should complete operation when onBeforeRegenerate returns false', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.executeBeforeRegenerateHook.mockResolvedValue(false);

        const result = await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(result.shouldProceed).toBe(false);
        expect(mockOperationLifecycle.completeOperation).toHaveBeenCalledWith('test-op-id');
        expect(mockBranchManager.switchToBranch).not.toHaveBeenCalled();
      });

      it('should fail operation when an error occurs', async () => {
        const testError = new Error('Test error');
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockBranchManager.switchToBranch.mockRejectedValue(testError);

        await expect(
          orchestrator.orchestrateRegenerateUserMessage({
            messageId: 'user-1',
            context: mockContext,
            displayMessages: createTestMessages(),
            dbMessages: createTestMessages(),
          }),
        ).rejects.toThrow(testError);

        expect(mockOperationLifecycle.failOperation).toHaveBeenCalledWith('test-op-id', testError);
      });

      it('should complete operation and call onRegenerateComplete after successful client execution', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.isGatewayModeEnabled.mockReturnValue(false);

        const onRegenerateComplete = vi.fn();

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          hooks: { onRegenerateComplete } as Partial<ConversationHooks>,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(mockOperationLifecycle.completeOperation).toHaveBeenCalledWith('test-op-id');
        expect(mockAgentExecutor.executeRegenerateCompleteHook).toHaveBeenCalledWith({
          messageId: 'user-1',
          hooks: expect.objectContaining({ onRegenerateComplete }),
        });
      });
    });

    describe('branch semantics', () => {
      it('should calculate next branch index based on dbMessages children count', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.isGatewayModeEnabled.mockReturnValue(false);

        const dbMessages: UIChatMessage[] = [
          { id: 'user-1', role: 'user', content: 'Hello' },
          { id: 'assistant-1', role: 'assistant', content: 'Response 1', parentId: 'user-1' },
          { id: 'assistant-2', role: 'assistant', content: 'Response 2', parentId: 'user-1' },
          { id: 'other-user', role: 'user', content: 'Other message' },
        ];

        mockBranchManager.calculateNextBranchIndex.mockReturnValue(2);

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages,
        });

        expect(mockBranchManager.calculateNextBranchIndex).toHaveBeenCalledWith('user-1', dbMessages);
        expect(mockBranchManager.switchToBranch).toHaveBeenCalledWith('user-1', 2, 'test-op-id');
      });

      it('should switch branch before executing agent', async () => {
        const callOrder: string[] = [];
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.isGatewayModeEnabled.mockReturnValue(false);

        mockBranchManager.switchToBranch.mockImplementation(async () => {
          callOrder.push('switchToBranch');
        });

        mockAgentExecutor.executeClientAgent.mockImplementation(async () => {
          callOrder.push('executeClientAgent');
        });

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(callOrder[0]).toBe('switchToBranch');
        expect(callOrder[1]).toBe('executeClientAgent');
      });

      it('should pass operationId to switchToBranch for context isolation', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockOperationLifecycle.startRegenerateOperation.mockReturnValue({ operationId: 'specific-op-123' });

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(mockBranchManager.switchToBranch).toHaveBeenCalledWith(
          'user-1',
          expect.any(Number),
          'specific-op-123',
        );
      });
    });

    describe('gateway vs client mode', () => {
      it('should execute gateway agent when gateway mode is enabled', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.isGatewayModeEnabled.mockReturnValue(true);

        const displayMessages = createTestMessages();
        const message = displayMessages[0];

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages,
          dbMessages: createTestMessages(),
        });

        expect(mockAgentExecutor.executeGatewayAgent).toHaveBeenCalledWith({
          context: mockContext,
          message,
          operationId: 'test-op-id',
          hooks: undefined,
        });
        expect(mockAgentExecutor.executeClientAgent).not.toHaveBeenCalled();
      });

      it('should execute client agent when gateway mode is disabled', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.isGatewayModeEnabled.mockReturnValue(false);
        mockAgentExecutor.buildRetryInitialContext.mockReturnValue({
          initialContext: { mentionedAgents: [] },
          phase: 'init',
        });

        const displayMessages = createTestMessages();

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages,
          dbMessages: createTestMessages(),
        });

        expect(mockAgentExecutor.executeClientAgent).toHaveBeenCalledWith({
          context: mockContext,
          contextMessages: displayMessages.slice(0, 1),
          initialContext: expect.anything(),
          operationId: 'test-op-id',
          messageId: 'user-1',
        });
        expect(mockAgentExecutor.executeGatewayAgent).not.toHaveBeenCalled();
      });

      it('should not complete operation immediately in gateway mode (waits for onComplete)', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.isGatewayModeEnabled.mockReturnValue(true);

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(mockOperationLifecycle.completeOperation).not.toHaveBeenCalled();
        expect(mockAgentExecutor.executeRegenerateCompleteHook).not.toHaveBeenCalled();
      });
    });

    describe('hook execution', () => {
      it('should execute onBeforeRegenerate hook and respect its return value', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);

        const onBeforeRegenerate = vi.fn().mockResolvedValue(true);

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          hooks: { onBeforeRegenerate } as Partial<ConversationHooks>,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(mockAgentExecutor.executeBeforeRegenerateHook).toHaveBeenCalledWith({
          messageId: 'user-1',
          hooks: expect.objectContaining({ onBeforeRegenerate }),
        });
        expect(mockBranchManager.switchToBranch).toHaveBeenCalled();
      });

      it('should pass hooks to executeGatewayAgent for onComplete callback', async () => {
        mockOperationLifecycle.isMessageProcessing.mockReturnValue(false);
        mockAgentExecutor.isGatewayModeEnabled.mockReturnValue(true);

        const hooks: Partial<ConversationHooks> = {
          onRegenerateComplete: vi.fn(),
        };

        await orchestrator.orchestrateRegenerateUserMessage({
          messageId: 'user-1',
          context: mockContext,
          hooks,
          displayMessages: createTestMessages(),
          dbMessages: createTestMessages(),
        });

        expect(mockAgentExecutor.executeGatewayAgent).toHaveBeenCalledWith(
          expect.objectContaining({ hooks }),
        );
      });
    });
  });

  describe('orchestrateDelAndRegenerateMessage', () => {
    describe('call order and branch semantics', () => {
      it('should delete message BEFORE regenerating parent user message', async () => {
        const callOrder: string[] = [];
        const regenerateUserMessage = vi.fn().mockImplementation(async () => {
          callOrder.push('regenerateUserMessage');
        });

        mockOperationLifecycle.startRegenerateOperation.mockReturnValue({ operationId: 'del-reg-op' });

        vi.mocked(mockChatStore.deleteMessage).mockImplementation(async () => {
          callOrder.push('deleteMessage');
        });

        const displayMessages: UIChatMessage[] = [
          { id: 'user-1', role: 'user', content: 'Hello' },
          { id: 'assistant-1', role: 'assistant', content: 'Hi there', parentId: 'user-1' },
        ];

        await orchestrator.orchestrateDelAndRegenerateMessage({
          assistantMessageId: 'assistant-1',
          context: mockContext,
          displayMessages,
          regenerateUserMessage,
        });

        expect(callOrder[0]).toBe('deleteMessage');
        expect(callOrder[1]).toBe('regenerateUserMessage');
      });

      it('should pass operationId to deleteMessage for context isolation', async () => {
        let capturedOperationId: string | undefined;
        const regenerateUserMessage = vi.fn().mockResolvedValue(undefined);

        mockOperationLifecycle.startRegenerateOperation.mockReturnValue({ operationId: 'del-op-456' });

        vi.mocked(mockChatStore.deleteMessage).mockImplementation(async (_id: string, opts?: any) => {
          capturedOperationId = opts?.operationId;
        });

        const displayMessages: UIChatMessage[] = [
          { id: 'user-1', role: 'user', content: 'Hello' },
          { id: 'assistant-1', role: 'assistant', content: 'Hi', parentId: 'user-1' },
        ];

        await orchestrator.orchestrateDelAndRegenerateMessage({
          assistantMessageId: 'assistant-1',
          context: mockContext,
          displayMessages,
          regenerateUserMessage,
        });

        expect(capturedOperationId).toBe('del-op-456');
      });

      it('should call regenerateUserMessage with parent user message ID (not assistant message ID)', async () => {
        let regeneratedUserId: string | undefined;
        const regenerateUserMessage = vi.fn().mockImplementation(async (userId: string) => {
          regeneratedUserId = userId;
        });

        mockOperationLifecycle.startRegenerateOperation.mockReturnValue({ operationId: 'test-op' });

        const displayMessages: UIChatMessage[] = [
          { id: 'user-parent', role: 'user', content: 'Hello' },
          { id: 'assistant-child', role: 'assistant', content: 'Hi', parentId: 'user-parent' },
        ];

        await orchestrator.orchestrateDelAndRegenerateMessage({
          assistantMessageId: 'assistant-child',
          context: mockContext,
          displayMessages,
          regenerateUserMessage,
        });

        expect(regeneratedUserId).toBe('user-parent');
        expect(regeneratedUserId).not.toBe('assistant-child');
      });

      it('should start operation with assistant message ID for tracking', async () => {
        const regenerateUserMessage = vi.fn().mockResolvedValue(undefined);

        const displayMessages: UIChatMessage[] = [
          { id: 'user-1', role: 'user', content: 'Hello' },
          { id: 'assistant-1', role: 'assistant', content: 'Hi', parentId: 'user-1' },
        ];

        await orchestrator.orchestrateDelAndRegenerateMessage({
          assistantMessageId: 'assistant-1',
          context: mockContext,
          displayMessages,
          regenerateUserMessage,
        });

        expect(mockOperationLifecycle.startRegenerateOperation).toHaveBeenCalledWith({
          context: mockContext,
          messageId: 'assistant-1',
        });
      });
    });

    describe('edge cases and validation', () => {
      it('should return early if assistant message is not found', async () => {
        const regenerateUserMessage = vi.fn();

        const result = await orchestrator.orchestrateDelAndRegenerateMessage({
          assistantMessageId: 'non-existent',
          context: mockContext,
          displayMessages: createTestMessages(),
          regenerateUserMessage,
        });

        expect(result.shouldProceed).toBe(false);
        expect(mockOperationLifecycle.startRegenerateOperation).not.toHaveBeenCalled();
        expect(regenerateUserMessage).not.toHaveBeenCalled();
      });

      it('should return early if assistant message has no parentId', async () => {
        const regenerateUserMessage = vi.fn();

        const displayMessages: UIChatMessage[] = [
          { id: 'assistant-no-parent', role: 'assistant', content: 'Orphan message' },
        ];

        const result = await orchestrator.orchestrateDelAndRegenerateMessage({
          assistantMessageId: 'assistant-no-parent',
          context: mockContext,
          displayMessages,
          regenerateUserMessage,
        });

        expect(result.shouldProceed).toBe(false);
        expect(mockOperationLifecycle.startRegenerateOperation).not.toHaveBeenCalled();
        expect(regenerateUserMessage).not.toHaveBeenCalled();
      });

      it('should rethrow errors from deleteMessage or regenerateUserMessage', async () => {
        const testError = new Error('Delete failed');
        const regenerateUserMessage = vi.fn().mockResolvedValue(undefined);

        mockOperationLifecycle.startRegenerateOperation.mockReturnValue({ operationId: 'fail-op' });

        vi.mocked(mockChatStore.deleteMessage).mockRejectedValue(testError);

        const displayMessages: UIChatMessage[] = [
          { id: 'user-1', role: 'user', content: 'Hello' },
          { id: 'assistant-1', role: 'assistant', content: 'Hi', parentId: 'user-1' },
        ];

        await expect(
          orchestrator.orchestrateDelAndRegenerateMessage({
            assistantMessageId: 'assistant-1',
            context: mockContext,
            displayMessages,
            regenerateUserMessage,
          }),
        ).rejects.toThrow(testError);
      });
    });

    describe('operation lifecycle for delAndRegenerate', () => {
      it('should complete operation after successful deletion and regeneration', async () => {
        const regenerateUserMessage = vi.fn().mockResolvedValue(undefined);

        mockOperationLifecycle.startRegenerateOperation.mockReturnValue({ operationId: 'success-op' });

        const displayMessages: UIChatMessage[] = [
          { id: 'user-1', role: 'user', content: 'Hello' },
          { id: 'assistant-1', role: 'assistant', content: 'Hi', parentId: 'user-1' },
        ];

        const result = await orchestrator.orchestrateDelAndRegenerateMessage({
          assistantMessageId: 'assistant-1',
          context: mockContext,
          displayMessages,
          regenerateUserMessage,
        });

        expect(result.shouldProceed).toBe(true);
        expect(result.operationId).toBe('success-op');
        expect(mockOperationLifecycle.completeOperation).toHaveBeenCalledWith('success-op');
      });

      it('should not complete operation on error (error propagates)', async () => {
        const testError = new Error('Something went wrong');
        const regenerateUserMessage = vi.fn().mockResolvedValue(undefined);

        mockOperationLifecycle.startRegenerateOperation.mockReturnValue({ operationId: 'error-op' });

        vi.mocked(mockChatStore.deleteMessage).mockRejectedValue(testError);

        const displayMessages: UIChatMessage[] = [
          { id: 'user-1', role: 'user', content: 'Hello' },
          { id: 'assistant-1', role: 'assistant', content: 'Hi', parentId: 'user-1' },
        ];

        await expect(
          orchestrator.orchestrateDelAndRegenerateMessage({
            assistantMessageId: 'assistant-1',
            context: mockContext,
            displayMessages,
            regenerateUserMessage,
          }),
        ).rejects.toThrow(testError);

        expect(mockOperationLifecycle.completeOperation).not.toHaveBeenCalled();
      });
    });
  });
});

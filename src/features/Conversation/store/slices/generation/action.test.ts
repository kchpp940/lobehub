import { AgentManagementIdentifier } from '@lobechat/builtin-tool-agent-management';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INPUT_LOADING_OPERATION_TYPES } from '@/store/chat/slices/operation/types';

import { type ConversationContext, type ConversationHooks } from '../../../types';
import { createStore } from '../../index';

// Mock useChatStore
const mockCancelOperations = vi.fn();
const mockCancelOperation = vi.fn();
const mockCancelSendMessageInServer = vi.fn();
const mockRegenerateUserMessage = vi.fn();
const mockRegenerateAssistantMessage = vi.fn();
const mockContinueGenerationMessage = vi.fn();
const mockDeleteMessage = vi.fn();
const mockSwitchMessageBranch = vi.fn();
const mockStartOperation = vi.fn(() => ({ operationId: 'test-op-id' }));
const mockCompleteOperation = vi.fn();
const mockFailOperation = vi.fn();
const mockInternalExecAgentRuntime = vi.fn();
const mockIsGatewayModeEnabled = vi.fn(() => false);
const mockExecuteGatewayAgent = vi.fn();

vi.mock('@/store/chat', () => ({
  useChatStore: {
    getState: vi.fn(() => ({
      messagesMap: {
        'session-1-': [
          { id: 'msg-1', role: 'user', content: 'Hello' },
          { id: 'msg-2', role: 'assistant', content: 'Hi there', parentId: 'msg-1' },
        ],
      },
      operations: {},
      operationsByMessage: {},

      cancelOperations: mockCancelOperations,
      cancelOperation: mockCancelOperation,
      cancelSendMessageInServer: mockCancelSendMessageInServer,
      regenerateUserMessage: mockRegenerateUserMessage,
      regenerateAssistantMessage: mockRegenerateAssistantMessage,
      continueGenerationMessage: mockContinueGenerationMessage,
      deleteMessage: mockDeleteMessage,
      switchMessageBranch: mockSwitchMessageBranch,
      startOperation: mockStartOperation,
      completeOperation: mockCompleteOperation,
      failOperation: mockFailOperation,
      internal_execAgentRuntime: mockInternalExecAgentRuntime,
      isGatewayModeEnabled: mockIsGatewayModeEnabled,
      executeGatewayAgent: mockExecuteGatewayAgent,
    })),
    setState: vi.fn(),
  },
}));

describe('Generation Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllTimers();
  });

  describe('stopGenerating', () => {
    it('should cancel all running execAgentRuntime operations', () => {
      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
      };

      const store = createStore({ context });

      act(() => {
        store.getState().stopGenerating();
      });

      expect(mockCancelOperations).toHaveBeenCalledWith(
        {
          type: INPUT_LOADING_OPERATION_TYPES,
          status: 'running',
          agentId: 'session-1',
          topicId: 'topic-1',
        },
        expect.any(String),
      );
    });

    it('should call onGenerationStop hook', () => {
      const onGenerationStop = vi.fn();
      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };
      const hooks: ConversationHooks = { onGenerationStop };

      const store = createStore({ context, hooks });

      act(() => {
        store.getState().stopGenerating();
      });

      expect(onGenerationStop).toHaveBeenCalledTimes(1);
    });
  });

  describe('cancelOperation', () => {
    it('should cancel specific operation via ChatStore', () => {
      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      act(() => {
        store.getState().cancelOperation('op-1', 'User cancelled');
      });

      expect(mockCancelOperation).toHaveBeenCalledWith('op-1', 'User cancelled');
    });

    it('should call onOperationCancelled hook', () => {
      const onOperationCancelled = vi.fn();
      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };
      const hooks: ConversationHooks = { onOperationCancelled };

      const store = createStore({ context, hooks });

      act(() => {
        store.getState().cancelOperation('op-1');
      });

      expect(onOperationCancelled).toHaveBeenCalledWith('op-1');
    });
  });

  describe('clearOperations', () => {
    it('should be a no-op since operations are managed by ChatStore', () => {
      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // clearOperations should be callable without error
      act(() => {
        store.getState().clearOperations();
      });

      // No assertions needed - it's a no-op
    });
  });

  describe('continueGeneration', () => {
    it('should continue generation from assistantGroup message with last child as blockId', async () => {
      // Reset mock to ensure all required functions are available
      vi.mocked(await import('@/store/chat').then((m) => m.useChatStore.getState)).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
        groupId: 'group-1',
      };

      const store = createStore({ context });

      // Set displayMessages with assistantGroup message containing children
      act(() => {
        store.setState({
          displayMessages: [
            {
              id: 'group-msg-1',
              role: 'assistantGroup',
              content: '',
              children: [
                { id: 'child-1', content: 'First response' },
                { id: 'child-2', content: 'Second response' },
              ],
            },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().continueGeneration('group-msg-1');
      });

      // Should create operation with groupMessageId
      expect(mockStartOperation).toHaveBeenCalledWith({
        context: { ...context, messageId: 'group-msg-1' },
        type: 'continue',
      });

      // Should call internal_execAgentRuntime with last child id as parentMessageId
      expect(mockInternalExecAgentRuntime).toHaveBeenCalledWith(
        expect.objectContaining({
          context,
          parentMessageId: 'child-2', // last child's id
          parentMessageType: 'assistantGroup',
          parentOperationId: 'test-op-id',
        }),
      );
    });

    it('should not continue if message is not assistantGroup', async () => {
      // Reset mock to ensure all required functions are available
      vi.mocked(await import('@/store/chat').then((m) => m.useChatStore.getState)).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set displayMessages with regular assistant message (not assistantGroup)
      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'assistant', content: 'Hello' }],
        } as any);
      });

      await act(async () => {
        await store.getState().continueGeneration('msg-1');
      });

      // Should not create operation if message is not assistantGroup
      expect(mockStartOperation).not.toHaveBeenCalled();
      expect(mockInternalExecAgentRuntime).not.toHaveBeenCalled();
    });

    it('should not continue if assistantGroup has no children', async () => {
      // Reset mock to ensure all required functions are available
      vi.mocked(await import('@/store/chat').then((m) => m.useChatStore.getState)).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set displayMessages with assistantGroup but no children
      act(() => {
        store.setState({
          displayMessages: [
            { id: 'group-msg-1', role: 'assistantGroup', content: '', children: [] },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().continueGeneration('group-msg-1');
      });

      // Should not create operation if no children
      expect(mockStartOperation).not.toHaveBeenCalled();
      expect(mockInternalExecAgentRuntime).not.toHaveBeenCalled();
    });

    it('should call onBeforeContinue hook and respect false return', async () => {
      // Reset mock to ensure all required functions are available
      vi.mocked(await import('@/store/chat').then((m) => m.useChatStore.getState)).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const onBeforeContinue = vi.fn().mockResolvedValue(false);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };
      const hooks: ConversationHooks = { onBeforeContinue };

      const store = createStore({ context, hooks });

      // Set displayMessages with assistantGroup
      act(() => {
        store.setState({
          displayMessages: [
            {
              id: 'group-msg-1',
              role: 'assistantGroup',
              content: '',
              children: [{ id: 'child-1', content: 'Response' }],
            },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().continueGeneration('group-msg-1');
      });

      expect(onBeforeContinue).toHaveBeenCalledWith('group-msg-1');
      // Should not call internal_execAgentRuntime if hook returns false
      expect(mockInternalExecAgentRuntime).not.toHaveBeenCalled();
    });

    it('should call onContinueComplete hook after continuation', async () => {
      // Reset mock to ensure all required functions are available
      vi.mocked(await import('@/store/chat').then((m) => m.useChatStore.getState)).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime.mockResolvedValue(undefined),
      } as any);

      const onContinueComplete = vi.fn();

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };
      const hooks: ConversationHooks = { onContinueComplete };

      const store = createStore({ context, hooks });

      // Set displayMessages with assistantGroup
      act(() => {
        store.setState({
          displayMessages: [
            {
              id: 'group-msg-1',
              role: 'assistantGroup',
              content: '',
              children: [{ id: 'child-1', content: 'Response' }],
            },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().continueGeneration('group-msg-1');
      });

      expect(onContinueComplete).toHaveBeenCalledWith('group-msg-1');
    });

    it('should not continue if message is not found', async () => {
      // Reset mock to ensure all required functions are available
      vi.mocked(await import('@/store/chat').then((m) => m.useChatStore.getState)).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set empty displayMessages
      act(() => {
        store.setState({
          displayMessages: [],
        } as any);
      });

      await act(async () => {
        await store.getState().continueGeneration('msg-not-exist');
      });

      // Should not create operation if message not found
      expect(mockStartOperation).not.toHaveBeenCalled();
      expect(mockInternalExecAgentRuntime).not.toHaveBeenCalled();
    });
  });

  describe('delAndRegenerateMessage', () => {
    it('should create operation with context and pass operationId to deleteMessage', async () => {
      // Re-setup mock to ensure all required functions are available
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        cancelOperations: mockCancelOperations,
        cancelOperation: mockCancelOperation,
        deleteMessage: mockDeleteMessage,
        switchMessageBranch: mockSwitchMessageBranch,
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
        groupId: 'group-1',
      };

      const store = createStore({ context });

      // Set displayMessages after store creation
      act(() => {
        store.setState({
          displayMessages: [
            { id: 'msg-1', role: 'user', content: 'Hello' },
            { id: 'msg-2', role: 'assistant', content: 'Hi there', parentId: 'msg-1' },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().delAndRegenerateMessage('msg-2');
      });

      // Should create operation with context
      expect(mockStartOperation).toHaveBeenCalledWith({
        context: { ...context, messageId: 'msg-2' },
        type: 'regenerate',
      });

      // Should pass operationId to deleteMessage for correct context isolation
      expect(mockDeleteMessage).toHaveBeenCalledWith('msg-2', { operationId: 'test-op-id' });

      // Should complete operation
      expect(mockCompleteOperation).toHaveBeenCalledWith('test-op-id');
    });

    it('should delete message BEFORE regeneration to prevent message not found issue (LOBE-2533)', async () => {
      // This test verifies the fix:
      // When "delete and regenerate" is called, if regeneration happens first,
      // it switches to a new branch, causing the original message to no longer
      // appear in displayMessages. Then deleteMessage cannot find the message
      // and fails silently.
      //
      // The fix: delete first, then regenerate.

      const callOrder: string[] = [];

      // Re-setup mock to track call order
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        cancelOperations: mockCancelOperations,
        cancelOperation: mockCancelOperation,
        deleteMessage: vi.fn().mockImplementation(() => {
          callOrder.push('deleteMessage');
          return Promise.resolve();
        }),
        switchMessageBranch: vi.fn().mockImplementation(() => {
          callOrder.push('switchMessageBranch');
          return Promise.resolve();
        }),
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: vi.fn().mockImplementation(() => {
          callOrder.push('internal_execAgentRuntime');
          return Promise.resolve();
        }),
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
        groupId: 'group-1',
      };

      const store = createStore({ context });

      // Set displayMessages and dbMessages
      act(() => {
        store.setState({
          displayMessages: [
            { id: 'msg-1', role: 'user', content: 'Hello' },
            { id: 'msg-2', role: 'assistant', content: 'Hi there', parentId: 'msg-1' },
          ],
          dbMessages: [
            { id: 'msg-1', role: 'user', content: 'Hello' },
            { id: 'msg-2', role: 'assistant', content: 'Hi there', parentId: 'msg-1' },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().delAndRegenerateMessage('msg-2');
      });

      // CRITICAL: deleteMessage must be called BEFORE switchMessageBranch and internal_execAgentRuntime
      // If regeneration (which calls switchMessageBranch) happens first, the message
      // won't be found in displayMessages and deletion will fail silently.
      expect(callOrder[0]).toBe('deleteMessage');
      expect(callOrder).toContain('switchMessageBranch');
      expect(callOrder).toContain('internal_execAgentRuntime');

      // Verify deleteMessage is called before any regeneration-related calls
      const deleteIndex = callOrder.indexOf('deleteMessage');
      const switchIndex = callOrder.indexOf('switchMessageBranch');
      const execIndex = callOrder.indexOf('internal_execAgentRuntime');

      expect(deleteIndex).toBeLessThan(switchIndex);
      expect(deleteIndex).toBeLessThan(execIndex);
    });

    it('should not proceed if assistant message has no parentId', async () => {
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        deleteMessage: mockDeleteMessage,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set displayMessages with assistant message that has no parentId
      act(() => {
        store.setState({
          displayMessages: [
            { id: 'msg-1', role: 'assistant', content: 'Hi there' }, // no parentId
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().delAndRegenerateMessage('msg-1');
      });

      // Should not proceed - no operation created, no delete called
      expect(mockStartOperation).not.toHaveBeenCalled();
      expect(mockDeleteMessage).not.toHaveBeenCalled();
    });

    it('should delete current assistant message first then call regenerate on parent user message', async () => {
      // Regression test: delAndRegenerate should:
      // 1. Delete the current assistant message FIRST
      // 2. Then call regenerateUserMessage on the PARENT user message
      // 3. The branch semantics should be based on the parent user message's children
      //
      // This test verifies that:
      // - deleteMessage is called with the assistant message ID
      // - regenerateUserMessage is called with the parent user message ID
      // - The order is correct (delete first, then regenerate)

      const { useChatStore } = await import('@/store/chat');

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
        groupId: 'group-1',
      };

      // Track calls to verify order and parameters
      const callOrder: string[] = [];
      const deleteMessageCalls: string[] = [];
      let regenerateUserMessageCalledWith: string | undefined;

      // Setup: user message (user-1) has 2 assistant children (assistant-1 and assistant-2)
      // We will call delAndRegenerateMessage on assistant-1
      const displayMessages = [
        { id: 'user-1', role: 'user', content: 'Hello' },
        { id: 'assistant-1', role: 'assistant', content: 'Response 1', parentId: 'user-1' },
        { id: 'assistant-2', role: 'assistant', content: 'Response 2', parentId: 'user-1' },
      ];

      // dbMessages includes all children for branch index calculation
      const dbMessages = [
        { id: 'user-1', role: 'user', content: 'Hello' },
        { id: 'assistant-1', role: 'assistant', content: 'Response 1', parentId: 'user-1' },
        { id: 'assistant-2', role: 'assistant', content: 'Response 2', parentId: 'user-1' },
      ];

      // Create store first so we can mock regenerateUserMessage
      const store = createStore({ context });

      // Mock useChatStore.getState
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: vi.fn().mockImplementation(() => {
          callOrder.push('startOperation');
          return { operationId: 'test-op-id' };
        }),
        completeOperation: vi.fn().mockImplementation(() => {
          callOrder.push('completeOperation');
        }),
        failOperation: mockFailOperation,
        deleteMessage: vi.fn().mockImplementation((messageId: string) => {
          callOrder.push('deleteMessage');
          deleteMessageCalls.push(messageId);
          return Promise.resolve();
        }),
        switchMessageBranch: vi.fn().mockImplementation(() => {
          callOrder.push('switchMessageBranch');
          return Promise.resolve();
        }),
        internal_execAgentRuntime: vi.fn().mockImplementation(() => {
          callOrder.push('internal_execAgentRuntime');
          return Promise.resolve();
        }),
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      // Set displayMessages and dbMessages
      act(() => {
        store.setState({
          displayMessages,
          dbMessages,
        } as any);
      });

      // Mock regenerateUserMessage on the store to track calls
      const originalRegenerateUserMessage = store.getState().regenerateUserMessage;
      const mockRegenerateUserMessage = vi.fn().mockImplementation(async (userId: string) => {
        callOrder.push('regenerateUserMessage');
        regenerateUserMessageCalledWith = userId;
        // We need to actually call the original to complete the test
        // But we need to re-mock useChatStore.getState for the inner call
        vi.mocked(useChatStore.getState).mockReturnValue({
          messagesMap: {},
          operations: {},
          operationsByMessage: {},
          startOperation: vi.fn().mockReturnValue({ operationId: 'inner-op-id' }),
          completeOperation: mockCompleteOperation,
          failOperation: mockFailOperation,
          deleteMessage: mockDeleteMessage,
          switchMessageBranch: mockSwitchMessageBranch,
          internal_execAgentRuntime: mockInternalExecAgentRuntime,
          isGatewayModeEnabled: mockIsGatewayModeEnabled,
        } as any);
      });

      // Replace the store's regenerateUserMessage with our mock
      act(() => {
        store.setState({
          regenerateUserMessage: mockRegenerateUserMessage,
        } as any);
      });

      await act(async () => {
        await store.getState().delAndRegenerateMessage('assistant-1');
      });

      // CRITICAL: deleteMessage should be called with 'assistant-1' (the assistant message)
      expect(deleteMessageCalls).toContain('assistant-1');

      // CRITICAL: regenerateUserMessage should be called with 'user-1' (the parent user message)
      // This is what "branch semantics are preserved" means:
      // The regeneration is based on the parent user message, not the deleted assistant message
      expect(regenerateUserMessageCalledWith).toBe('user-1');

      // Verify call order: deleteMessage should be called BEFORE regenerateUserMessage
      const deleteIndex = callOrder.indexOf('deleteMessage');
      const regenerateIndex = callOrder.indexOf('regenerateUserMessage');

      expect(deleteIndex).toBeLessThan(regenerateIndex);

      // Also verify startOperation is called first
      expect(callOrder[0]).toBe('startOperation');
    });
  });

  describe('delAndResendThreadMessage', () => {
    it('should create operation with context and pass operationId to deleteMessage', async () => {
      // Re-setup mock to ensure startOperation is available
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        cancelOperations: mockCancelOperations,
        cancelOperation: mockCancelOperation,
        deleteMessage: mockDeleteMessage,
        switchMessageBranch: mockSwitchMessageBranch,
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: 'thread-1',
        groupId: 'group-1',
      };

      const store = createStore({ context });

      // Set displayMessages after store creation
      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
        } as any);
      });

      await act(async () => {
        await store.getState().delAndResendThreadMessage('msg-1');
      });

      // Should create operation with context including threadId
      expect(mockStartOperation).toHaveBeenCalledWith({
        context: { ...context, messageId: 'msg-1' },
        type: 'regenerate',
      });

      // Should pass operationId to deleteMessage
      expect(mockDeleteMessage).toHaveBeenCalledWith('msg-1', { operationId: 'test-op-id' });

      // Should complete operation
      expect(mockCompleteOperation).toHaveBeenCalledWith('test-op-id');
    });
  });

  describe('regenerateUserMessage', () => {
    it('should pass operationId to switchMessageBranch for correct context', async () => {
      // Re-setup mock with all required properties
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        cancelOperations: mockCancelOperations,
        cancelOperation: mockCancelOperation,
        deleteMessage: mockDeleteMessage,
        switchMessageBranch: mockSwitchMessageBranch,
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
        groupId: 'group-1',
      };

      const store = createStore({ context });

      // Set displayMessages and dbMessages after store creation
      // dbMessages is used to calculate children count for branch index
      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello', branch: { count: 2 } }],
          dbMessages: [
            { id: 'msg-1', role: 'user', content: 'Hello' },
            { id: 'child-1', role: 'assistant', content: 'Response 1', parentId: 'msg-1' },
            { id: 'child-2', role: 'assistant', content: 'Response 2', parentId: 'msg-1' },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Should create operation with context
      expect(mockStartOperation).toHaveBeenCalledWith({
        context: { ...context, messageId: 'msg-1' },
        type: 'regenerate',
      });

      // Should pass operationId to switchMessageBranch
      // nextBranchIndex = childrenCount = 2 (two assistant messages with parentId: 'msg-1')
      expect(mockSwitchMessageBranch).toHaveBeenCalledWith('msg-1', 2, {
        operationId: 'test-op-id',
      });
    });

    it('should pass context to internal_execAgentRuntime', async () => {
      // Re-setup mock with all required properties
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        cancelOperations: mockCancelOperations,
        cancelOperation: mockCancelOperation,
        deleteMessage: mockDeleteMessage,
        switchMessageBranch: mockSwitchMessageBranch,
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
        groupId: 'group-1',
      };

      const store = createStore({ context });

      // Set displayMessages after store creation
      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Should pass full context to internal_execAgentRuntime
      expect(mockInternalExecAgentRuntime).toHaveBeenCalledWith(
        expect.objectContaining({
          context,
          parentMessageId: 'msg-1',
          parentMessageType: 'user',
          parentOperationId: 'test-op-id',
        }),
      );
    });

    it('should restore mention-based initialContext when regenerating a user message', async () => {
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        cancelOperations: mockCancelOperations,
        cancelOperation: mockCancelOperation,
        deleteMessage: mockDeleteMessage,
        switchMessageBranch: mockSwitchMessageBranch,
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
      };

      const store = createStore({ context });

      act(() => {
        store.setState({
          displayMessages: [
            {
              id: 'msg-1',
              role: 'user',
              content: '<mention name="Agent A" id="agent-a" /> hello',
              editorData: {
                root: {
                  type: 'root',
                  children: [
                    {
                      type: 'paragraph',
                      children: [
                        {
                          type: 'mention',
                          label: 'Agent A',
                          metadata: { id: 'agent-a', type: 'agent' },
                        },
                        { type: 'text', text: ' hello' },
                      ],
                    },
                  ],
                },
              },
            },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      expect(mockInternalExecAgentRuntime).toHaveBeenCalledWith(
        expect.objectContaining({
          initialContext: {
            initialContext: {
              mentionedAgents: [{ id: 'agent-a', name: 'Agent A' }],
              selectedTools: [{ identifier: AgentManagementIdentifier, name: 'Agent Management' }],
            },
            phase: 'init',
          },
        }),
      );
    });

    it('should use executeGatewayAgent when gateway mode is enabled', async () => {
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        isGatewayModeEnabled: vi.fn(() => true),
        executeGatewayAgent: mockExecuteGatewayAgent,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        switchMessageBranch: mockSwitchMessageBranch,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
      };

      const store = createStore({ context });

      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello world' }],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Should switch message branch before gateway call
      expect(mockSwitchMessageBranch).toHaveBeenCalledWith('msg-1', 0, {
        operationId: 'test-op-id',
      });

      // Should call executeGatewayAgent with parentMessageId, original content, and onComplete
      expect(mockExecuteGatewayAgent).toHaveBeenCalledWith(
        expect.objectContaining({
          context,
          message: 'Hello world',
          parentMessageId: 'msg-1',
          onComplete: expect.any(Function),
        }),
      );

      // Should NOT call client-mode internal_execAgentRuntime
      expect(mockInternalExecAgentRuntime).not.toHaveBeenCalled();

      // regenerate operation stays running until onComplete is called
      expect(mockCompleteOperation).not.toHaveBeenCalled();

      // Simulate gateway session complete
      const onComplete = mockExecuteGatewayAgent.mock.calls[0][0].onComplete;
      onComplete();
      expect(mockCompleteOperation).toHaveBeenCalledWith('test-op-id');
    });

    it('should call onRegenerateComplete hook after gateway regeneration', async () => {
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        isGatewayModeEnabled: vi.fn(() => true),
        executeGatewayAgent: mockExecuteGatewayAgent,
        switchMessageBranch: mockSwitchMessageBranch,
      } as any);

      const onRegenerateComplete = vi.fn();
      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
      };

      const store = createStore({ context, hooks: { onRegenerateComplete } });

      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Hook is called via onComplete callback, not directly
      expect(onRegenerateComplete).not.toHaveBeenCalled();

      // Simulate gateway session complete
      const onComplete = mockExecuteGatewayAgent.mock.calls[0][0].onComplete;
      onComplete();
      expect(onRegenerateComplete).toHaveBeenCalledWith('msg-1');
    });

    it('should fall back to client mode when gateway is disabled', async () => {
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},

        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        isGatewayModeEnabled: vi.fn(() => false),
        executeGatewayAgent: mockExecuteGatewayAgent,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        switchMessageBranch: mockSwitchMessageBranch,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
      };

      const store = createStore({ context });

      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Should NOT call executeGatewayAgent
      expect(mockExecuteGatewayAgent).not.toHaveBeenCalled();

      // Should call client-mode internal_execAgentRuntime
      expect(mockInternalExecAgentRuntime).toHaveBeenCalled();
    });

    it('should not regenerate if message is already loading', async () => {
      // Mock operation system to indicate message is processing
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {
          'op-1': {
            id: 'op-1',
            type: 'sendMessage',
            status: 'running',
            context: { messageIds: ['msg-1'] },
          },
        },
        operationsByMessage: { 'msg-1': ['op-1'] },
        startOperation: mockStartOperation,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set displayMessages after store creation
      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Should not create operation if already regenerating
      expect(mockStartOperation).not.toHaveBeenCalled();
    });

    it('should not repeat start operation during onBeforeRegenerate async period', async () => {
      // This test verifies the fix for race condition:
      // When onBeforeRegenerate is async, startOperation should be called BEFORE
      // the await, so that subsequent calls will see isMessageProcessing = true

      const { useChatStore } = await import('@/store/chat');

      let onBeforeRegenerateCalled = false;
      let secondCallHappened = false;

      const onBeforeRegenerate = vi.fn().mockImplementation(async () => {
        onBeforeRegenerateCalled = true;

        // Simulate another regenerateUserMessage call during the async wait
        // This should NOT create a new operation because startOperation is called
        // before the await
        if (!secondCallHappened) {
          secondCallHappened = true;
          await store.getState().regenerateUserMessage('msg-1');
        }

        return true;
      });

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({
        context,
        hooks: { onBeforeRegenerate } as Partial<ConversationHooks>,
      });

      // Set displayMessages and dbMessages
      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
          dbMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
        } as any);
      });

      // Track startOperation calls
      const startOperationCalls: any[] = [];
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: vi.fn().mockImplementation((...args) => {
          startOperationCalls.push(args);
          return { operationId: `op-${startOperationCalls.length}` };
        }),
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
        switchMessageBranch: mockSwitchMessageBranch,
      } as any);

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Verify onBeforeRegenerate was called
      expect(onBeforeRegenerate).toHaveBeenCalled();

      // CRITICAL: startOperation should be called ONLY ONCE
      // The second call during onBeforeRegenerate should see isMessageProcessing = true
      // and return early without creating a new operation
      expect(startOperationCalls.length).toBe(1);
    });

    it('should complete operation if onBeforeRegenerate returns false', async () => {
      // This test verifies that when onBeforeRegenerate returns false,
      // the operation that was created BEFORE the await is properly completed

      const { useChatStore } = await import('@/store/chat');

      const onBeforeRegenerate = vi.fn().mockResolvedValue(false);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({
        context,
        hooks: { onBeforeRegenerate } as Partial<ConversationHooks>,
      });

      // Set displayMessages
      act(() => {
        store.setState({
          displayMessages: [{ id: 'msg-1', role: 'user', content: 'Hello' }],
        } as any);
      });

      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
        switchMessageBranch: mockSwitchMessageBranch,
      } as any);

      await act(async () => {
        await store.getState().regenerateUserMessage('msg-1');
      });

      // Should have created an operation
      expect(mockStartOperation).toHaveBeenCalled();

      // Should have completed the operation since onBeforeRegenerate returned false
      expect(mockCompleteOperation).toHaveBeenCalledWith('test-op-id');

      // Should NOT have called internal_execAgentRuntime
      expect(mockInternalExecAgentRuntime).not.toHaveBeenCalled();
    });

    it('should switch to new branch based on existing child message count', async () => {
      // Regression test: regenerate should switch to new branch based on existing child message count
      // This test verifies the branch switching logic with various child counts

      const { useChatStore } = await import('@/store/chat');

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: 'topic-1',
        threadId: null,
        groupId: 'group-1',
      };

      // Test cases: different child message counts
      const testCases = [
        { childCount: 0, expectedBranchIndex: 0, description: 'no children' },
        { childCount: 1, expectedBranchIndex: 1, description: 'one child' },
        { childCount: 2, expectedBranchIndex: 2, description: 'two children' },
        { childCount: 5, expectedBranchIndex: 5, description: 'five children' },
      ];

      for (const testCase of testCases) {
        const { childCount, expectedBranchIndex, description } = testCase;

        // Create dbMessages with specified number of child messages
        const dbMessages: any[] = [
          { id: 'user-msg', role: 'user', content: 'Hello' },
        ];

        // Add child messages
        for (let i = 0; i < childCount; i++) {
          dbMessages.push({
            id: `child-${i}`,
            role: 'assistant',
            content: `Response ${i}`,
            parentId: 'user-msg',
          });
        }

        // Re-setup mock for each test case
        const trackedSwitchMessageBranch = vi.fn();
        vi.mocked(useChatStore.getState).mockReturnValue({
          messagesMap: {},
          operations: {},
          operationsByMessage: {},
          startOperation: vi.fn().mockReturnValue({ operationId: `op-${childCount}` }),
          completeOperation: mockCompleteOperation,
          failOperation: mockFailOperation,
          internal_execAgentRuntime: mockInternalExecAgentRuntime,
          isGatewayModeEnabled: mockIsGatewayModeEnabled,
          switchMessageBranch: trackedSwitchMessageBranch,
        } as any);

        const store = createStore({ context });

        act(() => {
          store.setState({
            displayMessages: [{ id: 'user-msg', role: 'user', content: 'Hello' }],
            dbMessages,
          } as any);
        });

        await act(async () => {
          await store.getState().regenerateUserMessage('user-msg');
        });

        // CRITICAL: branch index should equal the number of existing child messages
        // This ensures that each regenerate creates a new branch without overwriting existing ones
        expect(trackedSwitchMessageBranch).toHaveBeenCalledWith(
          'user-msg',
          expectedBranchIndex,
          expect.objectContaining({ operationId: expect.any(String) }),
        );

        vi.clearAllMocks();
      }
    });
  });

  describe('regenerateAssistantMessage', () => {
    it('should check parent user message processing state to prevent duplicate requests', async () => {
      // This test verifies that when regenerating an assistant message,
      // it delegates to regenerateUserMessage with the parent user message ID,
      // and the check is based on the parent message's processing state

      const { useChatStore } = await import('@/store/chat');

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set displayMessages with user message and assistant message
      // user-msg-1 is the parent of assistant-msg-1
      act(() => {
        store.setState({
          displayMessages: [
            { id: 'user-msg-1', role: 'user', content: 'Hello' },
            { id: 'assistant-msg-1', role: 'assistant', content: 'Hi', parentId: 'user-msg-1' },
          ],
          dbMessages: [
            { id: 'user-msg-1', role: 'user', content: 'Hello' },
            { id: 'assistant-msg-1', role: 'assistant', content: 'Hi', parentId: 'user-msg-1' },
          ],
        } as any);
      });

      // Track startOperation calls with their messageId
      const startOperationCalls: { messageId: string; type: string }[] = [];
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: vi.fn().mockImplementation((params: any) => {
          startOperationCalls.push({
            messageId: params.context?.messageId,
            type: params.type,
          });
          return { operationId: `op-${startOperationCalls.length}` };
        }),
        completeOperation: mockCompleteOperation,
        failOperation: mockFailOperation,
        internal_execAgentRuntime: mockInternalExecAgentRuntime,
        isGatewayModeEnabled: mockIsGatewayModeEnabled,
        switchMessageBranch: mockSwitchMessageBranch,
      } as any);

      await act(async () => {
        await store.getState().regenerateAssistantMessage('assistant-msg-1');
      });

      // Verify startOperation was called
      expect(startOperationCalls.length).toBe(1);

      // CRITICAL: The operation should be associated with the PARENT user message ID (user-msg-1),
      // NOT the assistant message ID (assistant-msg-1)
      // This ensures that isMessageProcessing check works correctly
      expect(startOperationCalls[0].messageId).toBe('user-msg-1');
      expect(startOperationCalls[0].type).toBe('regenerate');
    });

    it('should not regenerate if parent user message is already processing', async () => {
      // This test verifies that when the parent user message is already processing,
      // regenerateAssistantMessage will not create a new operation

      const { useChatStore } = await import('@/store/chat');

      // Mock operation system to indicate parent user message is already processing
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {
          'op-existing': {
            id: 'op-existing',
            type: 'regenerate',
            status: 'running',
            context: { messageId: 'user-msg-1' },
          },
        },
        operationsByMessage: { 'user-msg-1': ['op-existing'] },
        startOperation: mockStartOperation,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set displayMessages with user message and assistant message
      act(() => {
        store.setState({
          displayMessages: [
            { id: 'user-msg-1', role: 'user', content: 'Hello' },
            { id: 'assistant-msg-1', role: 'assistant', content: 'Hi', parentId: 'user-msg-1' },
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateAssistantMessage('assistant-msg-1');
      });

      // Should NOT create a new operation if parent user message is already processing
      expect(mockStartOperation).not.toHaveBeenCalled();
    });

    it('should not proceed if assistant message has no parentId', async () => {
      const { useChatStore } = await import('@/store/chat');
      vi.mocked(useChatStore.getState).mockReturnValue({
        messagesMap: {},
        operations: {},
        operationsByMessage: {},
        startOperation: mockStartOperation,
      } as any);

      const context: ConversationContext = {
        agentId: 'session-1',
        topicId: null,
        threadId: null,
      };

      const store = createStore({ context });

      // Set displayMessages with assistant message that has no parentId
      act(() => {
        store.setState({
          displayMessages: [
            { id: 'assistant-msg-1', role: 'assistant', content: 'Hi' }, // no parentId
          ],
        } as any);
      });

      await act(async () => {
        await store.getState().regenerateAssistantMessage('assistant-msg-1');
      });

      // Should not proceed - no operation created
      expect(mockStartOperation).not.toHaveBeenCalled();
    });
  });
});

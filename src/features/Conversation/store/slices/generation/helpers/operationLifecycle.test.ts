import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';

import { useChatStore } from '@/store/chat';
import { operationSelectors } from '@/store/chat/slices/operation/selectors';

import { type ConversationContext } from '../../../types';
import { OperationLifecycleImpl, createOperationLifecycle } from './operationLifecycle';

vi.mock('@/store/chat', () => ({
  useChatStore: {
    getState: vi.fn(),
  },
}));

vi.mock('@/store/chat/slices/operation/selectors', () => ({
  operationSelectors: {
    isMessageProcessing: vi.fn(),
  },
}));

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

describe('OperationLifecycleImpl', () => {
  let mockChatStore: Mocked<ReturnType<typeof useChatStore.getState>>;

  beforeEach(() => {
    vi.clearAllMocks();

    mockChatStore = {
      startOperation: vi.fn().mockReturnValue({ operationId: 'test-op-123' }),
      completeOperation: vi.fn(),
      failOperation: vi.fn(),
    } as any;

    vi.mocked(useChatStore.getState).mockReturnValue(mockChatStore);
  });

  describe('isMessageProcessing', () => {
    it('should delegate to operationSelectors.isMessageProcessing with chatStore state', () => {
      const messageId = 'msg-1';
      const isMessageProcessingMock = vi.fn().mockReturnValue(true);
      vi.mocked(operationSelectors.isMessageProcessing).mockReturnValue(isMessageProcessingMock);

      const lifecycle = new OperationLifecycleImpl();
      const result = lifecycle.isMessageProcessing(messageId);

      expect(operationSelectors.isMessageProcessing).toHaveBeenCalledWith(messageId);
      expect(isMessageProcessingMock).toHaveBeenCalledWith(mockChatStore);
      expect(result).toBe(true);
    });

    it('should return false when selector returns false', () => {
      const isMessageProcessingMock = vi.fn().mockReturnValue(false);
      vi.mocked(operationSelectors.isMessageProcessing).mockReturnValue(isMessageProcessingMock);

      const lifecycle = new OperationLifecycleImpl();
      const result = lifecycle.isMessageProcessing('msg-1');

      expect(result).toBe(false);
    });
  });

  describe('startRegenerateOperation', () => {
    it('should call chatStore.startOperation with correct parameters', () => {
      const lifecycle = new OperationLifecycleImpl();
      const messageId = 'user-msg-1';

      const result = lifecycle.startRegenerateOperation({
        context: mockContext,
        messageId,
      });

      expect(mockChatStore.startOperation).toHaveBeenCalledWith({
        context: { ...mockContext, messageId },
        type: 'regenerate',
      });
      expect(result.operationId).toBe('test-op-123');
    });

    it('should include threadId and groupId in context when provided', () => {
      const lifecycle = new OperationLifecycleImpl();
      const contextWithThread: ConversationContext = {
        agentId: 'agent-1',
        topicId: 'topic-1',
        threadId: 'thread-456',
        groupId: 'group-789',
      };

      lifecycle.startRegenerateOperation({
        context: contextWithThread,
        messageId: 'msg-1',
      });

      expect(mockChatStore.startOperation).toHaveBeenCalledWith({
        context: {
          ...contextWithThread,
          messageId: 'msg-1',
        },
        type: 'regenerate',
      });
    });
  });

  describe('completeOperation', () => {
    it('should call chatStore.completeOperation with operationId', () => {
      const lifecycle = new OperationLifecycleImpl();
      const operationId = 'op-to-complete';

      lifecycle.completeOperation(operationId);

      expect(mockChatStore.completeOperation).toHaveBeenCalledWith(operationId);
    });
  });

  describe('failOperation', () => {
    it('should call chatStore.failOperation with correct error format', () => {
      const lifecycle = new OperationLifecycleImpl();
      const operationId = 'op-that-failed';
      const testError = new Error('Something went wrong during regeneration');

      lifecycle.failOperation(operationId, testError);

      expect(mockChatStore.failOperation).toHaveBeenCalledWith(operationId, {
        message: 'Something went wrong during regeneration',
        type: 'RegenerateError',
      });
    });

    it('should handle errors without message property', () => {
      const lifecycle = new OperationLifecycleImpl();
      const operationId = 'op-failed';

      const weirdError = { name: 'CustomError' } as Error;
      Object.defineProperty(weirdError, 'message', {
        value: undefined,
        enumerable: true,
      });

      lifecycle.failOperation(operationId, weirdError);

      expect(mockChatStore.failOperation).toHaveBeenCalledWith(
        operationId,
        expect.objectContaining({
          type: 'RegenerateError',
        }),
      );
    });
  });

  describe('createOperationLifecycle', () => {
    it('should create an instance of OperationLifecycleImpl', () => {
      const lifecycle = createOperationLifecycle();

      expect(lifecycle).toBeInstanceOf(OperationLifecycleImpl);
      expect(typeof lifecycle.isMessageProcessing).toBe('function');
      expect(typeof lifecycle.startRegenerateOperation).toBe('function');
      expect(typeof lifecycle.completeOperation).toBe('function');
      expect(typeof lifecycle.failOperation).toBe('function');
    });
  });

  describe('integration with selector (regeneration guard)', () => {
    it('should prevent duplicate regenerations when message is already processing', () => {
      const isMessageProcessingMock = vi.fn().mockReturnValue(true);
      vi.mocked(operationSelectors.isMessageProcessing).mockReturnValue(isMessageProcessingMock);

      const lifecycle = new OperationLifecycleImpl();

      const isProcessing = lifecycle.isMessageProcessing('msg-1');

      expect(isProcessing).toBe(true);
    });

    it('should allow regeneration when message is not processing', () => {
      const isMessageProcessingMock = vi.fn().mockReturnValue(false);
      vi.mocked(operationSelectors.isMessageProcessing).mockReturnValue(isMessageProcessingMock);

      const lifecycle = new OperationLifecycleImpl();

      const isProcessing = lifecycle.isMessageProcessing('msg-1');

      expect(isProcessing).toBe(false);
    });
  });
});

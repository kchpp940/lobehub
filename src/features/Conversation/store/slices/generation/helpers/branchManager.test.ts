import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';

import { type UIChatMessage } from '@lobechat/types';

import { useChatStore } from '@/store/chat';

import { BranchManagerImpl, createBranchManager } from './branchManager';

vi.mock('@/store/chat', () => ({
  useChatStore: {
    getState: vi.fn(),
  },
}));

type Mocked<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? Mock<(...args: A) => R>
    : T[K];
};

describe('BranchManagerImpl', () => {
  let mockChatStore: Mocked<ReturnType<typeof useChatStore.getState>>;

  beforeEach(() => {
    vi.clearAllMocks();

    mockChatStore = {
      switchMessageBranch: vi.fn().mockResolvedValue(undefined),
    } as any;

    vi.mocked(useChatStore.getState).mockReturnValue(mockChatStore);
  });

  describe('calculateNextBranchIndex', () => {
    it('should return 0 when there are no child messages', () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-1';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-1', role: 'user', content: 'Hello' },
      ];

      const result = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(result).toBe(0);
    });

    it('should return the count of direct child messages', () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-1';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-1', role: 'user', content: 'Hello' },
        { id: 'assistant-1', role: 'assistant', content: 'Response 1', parentId: 'user-1' },
        { id: 'assistant-2', role: 'assistant', content: 'Response 2', parentId: 'user-1' },
      ];

      const result = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(result).toBe(2);
    });

    it('should only count direct children (parentId matches exactly)', () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-1';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-1', role: 'user', content: 'Hello' },
        { id: 'assistant-1', role: 'assistant', content: 'Response', parentId: 'user-1' },
        { id: 'tool-1', role: 'tool', content: 'Tool result', parentId: 'assistant-1' },
        { id: 'other-user', role: 'user', content: 'Other message' },
        { id: 'other-assistant', role: 'assistant', content: 'Other response', parentId: 'other-user' },
      ];

      const result = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(result).toBe(1);
    });

    it('should work with complex message trees', () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-root';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-root', role: 'user', content: 'Root question' },
        { id: 'assistant-branch-0', role: 'assistant', content: 'First attempt', parentId: 'user-root' },
        { id: 'assistant-branch-1', role: 'assistant', content: 'Second attempt', parentId: 'user-root' },
        { id: 'assistant-branch-2', role: 'assistant', content: 'Third attempt', parentId: 'user-root' },
        { id: 'tool-call-1', role: 'tool', content: 'Tool in branch 2', parentId: 'assistant-branch-2' },
        { id: 'assistant-branch-2-cont', role: 'assistant', content: 'Continue branch 2', parentId: 'tool-call-1' },
      ];

      const result = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(result).toBe(3);
    });

    it('should return 0 when dbMessages is empty', () => {
      const manager = new BranchManagerImpl();

      const result = manager.calculateNextBranchIndex('any-id', []);

      expect(result).toBe(0);
    });

    it('should not count messages with undefined parentId', () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-1';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-1', role: 'user', content: 'Hello' },
        { id: 'assistant-no-parent', role: 'assistant', content: 'No parent' },
        { id: 'assistant-with-parent', role: 'assistant', content: 'Has parent', parentId: 'user-1' },
      ];

      const result = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(result).toBe(1);
    });

    it('should not count messages with null parentId', () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-1';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-1', role: 'user', content: 'Hello' },
        { id: 'assistant-null-parent', role: 'assistant', content: 'Null parent', parentId: null as unknown as string },
        { id: 'assistant-with-parent', role: 'assistant', content: 'Has parent', parentId: 'user-1' },
      ];

      const result = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(result).toBe(1);
    });
  });

  describe('switchToBranch', () => {
    it('should call chatStore.switchMessageBranch with correct parameters', async () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-msg-1';
      const branchIndex = 2;
      const operationId = 'op-456';

      await manager.switchToBranch(userMessageId, branchIndex, operationId);

      expect(mockChatStore.switchMessageBranch).toHaveBeenCalledWith(
        userMessageId,
        branchIndex,
        { operationId },
      );
    });

    it('should pass operationId for context isolation', async () => {
      const manager = new BranchManagerImpl();

      await manager.switchToBranch('user-1', 0, 'specific-op-id');

      expect(mockChatStore.switchMessageBranch).toHaveBeenCalledWith(
        'user-1',
        0,
        { operationId: 'specific-op-id' },
      );
    });

    it('should resolve when switchMessageBranch resolves', async () => {
      const manager = new BranchManagerImpl();

      await expect(
        manager.switchToBranch('user-1', 1, 'op-1'),
      ).resolves.not.toThrow();
    });

    it('should reject when switchMessageBranch rejects', async () => {
      const manager = new BranchManagerImpl();
      const testError = new Error('Branch switch failed');

      vi.mocked(mockChatStore.switchMessageBranch).mockRejectedValue(testError);

      await expect(
        manager.switchToBranch('user-1', 1, 'op-1'),
      ).rejects.toThrow(testError);
    });
  });

  describe('createBranchManager', () => {
    it('should create an instance of BranchManagerImpl', () => {
      const manager = createBranchManager();

      expect(manager).toBeInstanceOf(BranchManagerImpl);
      expect(typeof manager.calculateNextBranchIndex).toBe('function');
      expect(typeof manager.switchToBranch).toBe('function');
    });
  });

  describe('branch semantics integration', () => {
    it('should calculate branch index and switch in correct order for regeneration', async () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-regenerate';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-regenerate', role: 'user', content: 'Regenerate me' },
        { id: 'assistant-0', role: 'assistant', content: 'Original response', parentId: 'user-regenerate' },
        { id: 'assistant-1', role: 'assistant', content: 'First regenerate', parentId: 'user-regenerate' },
      ];

      const nextBranchIndex = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(nextBranchIndex).toBe(2);

      await manager.switchToBranch(userMessageId, nextBranchIndex, 'op-regenerate');

      expect(mockChatStore.switchMessageBranch).toHaveBeenCalledWith(
        userMessageId,
        2,
        { operationId: 'op-regenerate' },
      );
    });

    it('should handle first regeneration (no existing children)', async () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-first';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-first', role: 'user', content: 'First message' },
      ];

      const nextBranchIndex = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(nextBranchIndex).toBe(0);

      await manager.switchToBranch(userMessageId, nextBranchIndex, 'op-first');

      expect(mockChatStore.switchMessageBranch).toHaveBeenCalledWith(
        userMessageId,
        0,
        { operationId: 'op-first' },
      );
    });

    it('should not include tool messages in branch count (only direct assistant children)', () => {
      const manager = new BranchManagerImpl();
      const userMessageId = 'user-with-tools';

      const dbMessages: UIChatMessage[] = [
        { id: 'user-with-tools', role: 'user', content: 'Use tools' },
        { id: 'assistant-0', role: 'assistant', content: 'Let me check...', parentId: 'user-with-tools' },
        { id: 'tool-1', role: 'tool', content: 'Search result', parentId: 'assistant-0' },
        { id: 'assistant-0-cont', role: 'assistant', content: 'Based on search...', parentId: 'tool-1' },
        { id: 'assistant-1', role: 'assistant', content: 'Different approach', parentId: 'user-with-tools' },
      ];

      const nextBranchIndex = manager.calculateNextBranchIndex(userMessageId, dbMessages);

      expect(nextBranchIndex).toBe(2);
    });
  });
});

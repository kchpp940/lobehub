import { useChatStore } from '@/store/chat';
import { type UIChatMessage } from '@lobechat/types';

export interface BranchManager {
  calculateNextBranchIndex(userMessageId: string, dbMessages: UIChatMessage[]): number;
  switchToBranch(
    userMessageId: string,
    branchIndex: number,
    operationId: string,
  ): Promise<void>;
}

export class BranchManagerImpl implements BranchManager {
  private chatStore: ReturnType<typeof useChatStore.getState>;

  constructor() {
    this.chatStore = useChatStore.getState();
  }

  calculateNextBranchIndex(userMessageId: string, dbMessages: UIChatMessage[]): number {
    return dbMessages.filter((m) => m.parentId === userMessageId).length;
  }

  async switchToBranch(
    userMessageId: string,
    branchIndex: number,
    operationId: string,
  ): Promise<void> {
    await this.chatStore.switchMessageBranch(userMessageId, branchIndex, {
      operationId,
    });
  }
}

export const createBranchManager = (): BranchManager => {
  return new BranchManagerImpl();
};

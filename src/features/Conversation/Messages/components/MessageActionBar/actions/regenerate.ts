import { RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { messageStateSelectors, useConversationStore } from '../../../../store';
import { defineAction } from '../defineAction';

export const regenerateAction = defineAction({
  key: 'regenerate',
  useBuild: (ctx) => {
    const { t } = useTranslation('chat');

    const targetMessageId = ctx.role === 'user' ? ctx.id : ctx.data.parentId;

    const isRegenerating = useConversationStore((s) =>
      targetMessageId ? messageStateSelectors.isMessageProcessing(targetMessageId)(s) : false,
    );

    const [regenerateUserMessage, regenerateAssistantMessage, deleteMessage] = useConversationStore(
      (s) => [s.regenerateUserMessage, s.regenerateAssistantMessage, s.deleteMessage],
    );

    return useMemo(
      () => ({
        disabled: isRegenerating,
        handleClick: () => {
          if (ctx.role === 'user') {
            regenerateUserMessage(ctx.id);
            if (ctx.data.error) deleteMessage(ctx.id);
          } else {
            regenerateAssistantMessage(ctx.id);
            if (ctx.data.error) deleteMessage(ctx.id);
          }
        },
        icon: RotateCcw,
        key: 'regenerate',
        label: t('messageAction.regenerate'),
        spin: isRegenerating || undefined,
      }),
      [
        t,
        ctx.id,
        ctx.role,
        ctx.data.error,
        ctx.data.parentId,
        isRegenerating,
        regenerateUserMessage,
        regenerateAssistantMessage,
        deleteMessage,
      ],
    );
  },
});

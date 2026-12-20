import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { LogSheet } from '@/components/LogSheet';

export default function LogScreen() {
  const params = useLocalSearchParams<{
    itemType?: string;
    id?: string;
    date?: string;
    meal?: string;
    logId?: string;
    context?: string;
  }>();
  const ingredientMode = params.context === 'ingredient';

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const done = (result: 'logged' | 'ingredient') => {
    if (result === 'ingredient') {
      router.dismissTo('/recipe' as never);
      return;
    }
    if (router.canDismiss()) router.dismissAll();
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <LogSheet
      logId={params.logId ? Number(params.logId) : null}
      itemType={params.itemType === 'recipe' ? 'recipe' : 'food'}
      itemId={params.id ? Number(params.id) : null}
      date={typeof params.date === 'string' ? params.date : undefined}
      meal={typeof params.meal === 'string' ? params.meal : undefined}
      ingredientMode={ingredientMode}
      onClose={close}
      onDone={done}
    />
  );
}

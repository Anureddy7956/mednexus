import { useState } from 'react';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { ChatView } from '@/components/smart/ChatView';
import { DashboardView } from '@/components/smart/DashboardView';
import { SOSChip, Segmented } from '@/components/ui';
import { useApp } from '@/state/AppContext';

/** Smart Mode — chat + dashboard for literate users. */
export default function SmartMode() {
  const { t } = useApp();
  const [tab, setTab] = useState<'chat' | 'dashboard'>('chat');
  return (
    <Screen
      scroll={false}
      header={
        <>
          <View style={{ flex: 1 }}>
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'chat', label: t('chat') },
                { value: 'dashboard', label: t('dashboard') },
              ]}
            />
          </View>
          <SOSChip />
        </>
      }
      contentStyle={{ paddingBottom: 0 }}
    >
      {tab === 'chat' ? <ChatView /> : <DashboardView />}
    </Screen>
  );
}

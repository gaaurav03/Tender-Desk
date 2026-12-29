'use client';

import { NotForGuests } from '@/components/guest';
import { useState } from 'react';
import { useCan } from '@/components/session';
import { Card, EmptyState, PageHeader, Tabs } from '@/components/ui';
import { ProfileTab } from './profile-tab';
import { RulesTab } from './rules-tab';
import { AlertsTab } from './alerts-tab';
import { UsersTab } from './users-tab';
import { SystemTab } from './system-tab';

type Tab = 'profile' | 'rules' | 'alerts' | 'users' | 'system';

export default function SettingsPage() {
  return (
    <NotForGuests what="Settings">
      <SettingsPageInner />
    </NotForGuests>
  );
}

function SettingsPageInner() {
  const isAdmin = useCan('admin');
  const [tab, setTab] = useState<Tab>('profile');
  if (!isAdmin)
    return (
      <>
        <PageHeader title="Settings" />
        <Card>
          <EmptyState icon="shield" title="Admins only">
            Company profile, scoring, users and spending caps are managed by an admin.
          </EmptyState>
        </Card>
      </>
    );
  return (
    <>
      <PageHeader
        title="Settings"
        description="Company settings live in the database, never in code. Every change is versioned and audited."
      />
      <div className="mb-5 border-b border-line">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'profile', label: 'Company profile' },
            { value: 'rules', label: 'Scoring and terms' },
            { value: 'alerts', label: 'Alerts and limits' },
            { value: 'users', label: 'Users' },
            { value: 'system', label: 'System and drills' },
          ]}
        />
      </div>
      {tab === 'profile' && <ProfileTab />}
      {tab === 'rules' && <RulesTab />}
      {tab === 'alerts' && <AlertsTab />}
      {tab === 'users' && <UsersTab />}
      {tab === 'system' && <SystemTab />}
    </>
  );
}

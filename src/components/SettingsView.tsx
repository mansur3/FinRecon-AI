import React, { useState } from 'react';
import { Save, Building2, UserPlus, Trash2 } from 'lucide-react';
import type { OrganizationRecord, RbacRole } from '../types/finrecon';

const RBAC_ROLES: RbacRole[] = [
  'SUPER_ADMIN',
  'ORG_ADMIN',
  'FINANCE_MANAGER',
  'ACCOUNTANT',
  'AP_OFFICER',
  'AR_OFFICER',
  'PAYMENT_VERIFIER',
  'DEPT_MANAGER',
  'AUDITOR',
  'READ_ONLY',
];

interface SettingsViewProps {
  org: OrganizationRecord;
  organizations: OrganizationRecord[];
  currentUid: string;
  currentRole: RbacRole;
  members: Array<{
    id: string;
    uid: string;
    email: string;
    displayName: string;
    role: RbacRole;
    department: string;
    branch: string;
  }>;
  onSaveSettings: (updates: Partial<OrganizationRecord>) => Promise<void>;
  onSwitchOrg: (orgId: string) => Promise<void>;
  onCreateOrg: (params: { name: string; currency: string; tier1Limit: number; tier2Limit: number }) => Promise<void>;
  onUpsertMember: (params: {
    memberUid: string;
    email: string;
    displayName: string;
    role: RbacRole;
    department: string;
    branch: string;
    isNew: boolean;
  }) => Promise<void>;
  onRemoveMember: (memberUid: string) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  org,
  organizations,
  currentUid,
  currentRole,
  members,
  onSaveSettings,
  onSwitchOrg,
  onCreateOrg,
  onUpsertMember,
  onRemoveMember,
}) => {
  const [name, setName] = useState(org.name);
  const [currency, setCurrency] = useState(org.currency);
  const [tier1Limit, setTier1Limit] = useState(String(org.tier1Limit));
  const [tier2Limit, setTier2Limit] = useState(String(org.tier2Limit));
  const [retentionDays, setRetentionDays] = useState(String(org.retentionDays));
  const [allowedSenders, setAllowedSenders] = useState(org.allowedSenders || '');
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(org.autoReplyEnabled);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgCurrency, setNewOrgCurrency] = useState('INR');
  const [creatingOrg, setCreatingOrg] = useState(false);

  const [showAddMember, setShowAddMember] = useState(false);
  const [mUid, setMUid] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mName, setMName] = useState('');
  const [mRole, setMRole] = useState<RbacRole>('FINANCE_MANAGER');
  const [mDept, setMDept] = useState('Finance');
  const [mBranch, setMBranch] = useState('HQ');
  const [memberNotice, setMemberNotice] = useState<string | null>(null);

  const isAdmin = currentRole === 'SUPER_ADMIN' || currentRole === 'ORG_ADMIN' || org.ownerUid === currentUid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(null);
    try {
      await onSaveSettings({
        name: name.trim(),
        currency: currency.trim().toUpperCase().slice(0, 3),
        tier1Limit: Number(tier1Limit) || 10000,
        tier2Limit: Number(tier2Limit) || 100000,
        retentionDays: Number(retentionDays) || 2555,
        allowedSenders: allowedSenders.trim(),
        autoReplyEnabled,
      });
      setSavedNotice('Organization approval thresholds and ingestion policies updated.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setCreatingOrg(true);
    try {
      await onCreateOrg({
        name: newOrgName.trim(),
        currency: newOrgCurrency.trim().toUpperCase().slice(0, 3) || 'INR',
        tier1Limit: Number(tier1Limit) || 10000,
        tier2Limit: Number(tier2Limit) || 100000,
      });
      setNewOrgName('');
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mEmail.trim() || !mName.trim()) return;
    const sanitizedUid = (mUid.trim() || mEmail.trim().replace(/[^a-zA-Z0-9_-]/g, '_')).slice(0, 120);
    setMemberNotice(null);
    try {
      await onUpsertMember({
        memberUid: sanitizedUid,
        email: mEmail.trim(),
        displayName: mName.trim(),
        role: mRole,
        department: mDept.trim() || 'Finance',
        branch: mBranch.trim() || 'HQ',
        isNew: true,
      });
      setMUid('');
      setMEmail('');
      setMName('');
      setShowAddMember(false);
      setMemberNotice(`Assigned RBAC role ${mRole} to ${mEmail.trim()}.`);
    } catch (err) {
      setMemberNotice(err instanceof Error ? err.message : 'Failed to assign member.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Multi-Company Tenant Management */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 dark:bg-slate-900 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-4 h-4 text-teal-600" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Multi-Company Tenant Workspaces ({organizations.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Isolated ledgers, RBAC members, approval policies, and Gmail ingestion pipelines per enterprise client.
              </p>
            </div>
          </div>
          {organizations.length > 1 && (
            <select
              aria-label="Active Enterprise Workspace"
              value={org.id}
              onChange={(e) => void onSwitchOrg(e.target.value)}
              className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.currency})
                </option>
              ))}
            </select>
          )}
        </div>

        <form onSubmit={handleCreateOrg} className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <input
            type="text"
            required
            value={newOrgName}
            onChange={(e) => setNewOrgName(e.target.value)}
            placeholder="New Client / Subsidiary Company Name"
            className="sm:col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
          />
          <input
            type="text"
            maxLength={3}
            value={newOrgCurrency}
            onChange={(e) => setNewOrgCurrency(e.target.value.toUpperCase())}
            placeholder="Currency (INR/USD/EUR)"
            className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={creatingOrg}
            className="px-4 py-2 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-60"
          >
            {creatingOrg ? 'Provisioning…' : 'Create Tenant Workspace'}
          </button>
        </form>
      </div>

      {/* Organization Approval & Policy Settings */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 dark:bg-slate-900 dark:border-slate-800"
      >
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Organization Approval Policy &amp; Ingestion Controls
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure tiered RBAC monetary limits, Gmail sender allowlists, and document retention policies.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Organization Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Default Currency (ISO)
            </label>
            <input
              type="text"
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Retention Policy (Days)
            </label>
            <input
              type="number"
              min={30}
              max={3650}
              value={retentionDays}
              onChange={(e) => setRetentionDays(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Tier 1 Limit (Accountant Approval ≤)
            </label>
            <input
              type="number"
              value={tier1Limit}
              onChange={(e) => setTier1Limit(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Tier 2 Limit (Finance Manager ≤; above requires Org Admin)
            </label>
            <input
              type="number"
              value={tier2Limit}
              onChange={(e) => setTier2Limit(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Gmail Sender Allowlist (comma-separated domains/emails)
            </label>
            <input
              type="text"
              value={allowedSenders}
              onChange={(e) => setAllowedSenders(e.target.value)}
              placeholder="e.g. billing@vendor.com, hdfcbank.net"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoReplyEnabled}
            onChange={(e) => setAutoReplyEnabled(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>Enable approved Gmail confirmation reply suggestions after payment verification</span>
        </label>

        <div className="flex items-center justify-between gap-4 pt-2">
          {savedNotice ? (
            <span className="text-xs text-teal-700 dark:text-teal-400">{savedNotice}</span>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={saving || !isAdmin}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving…' : 'Save Policy Settings'}</span>
          </button>
        </div>
      </form>

      {/* RBAC Members Management */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Enterprise Users, Branches &amp; RBAC Role Assignments ({members.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Supports all 10 enterprise roles with branch &amp; department separation of duties.
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAddMember((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer dark:bg-slate-100 dark:text-slate-900"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Assign User Role</span>
            </button>
          )}
        </div>

        {showAddMember && (
          <form onSubmit={handleAddMember} className="p-5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-6 gap-3">
            <input
              type="text"
              required
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Full Name"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <input
              type="email"
              required
              value={mEmail}
              onChange={(e) => setMEmail(e.target.value)}
              placeholder="user@company.com"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <input
              type="text"
              value={mUid}
              onChange={(e) => setMUid(e.target.value)}
              placeholder="Auth UID (optional)"
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <select
              value={mRole}
              onChange={(e) => setMRole(e.target.value as RbacRole)}
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            >
              {RBAC_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={mDept}
                onChange={(e) => setMDept(e.target.value)}
                placeholder="Dept"
                className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
              />
              <input
                type="text"
                value={mBranch}
                onChange={(e) => setMBranch(e.target.value)}
                placeholder="Branch"
                className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-2 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              Save Member
            </button>
          </form>
        )}

        {memberNotice && (
          <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-teal-700 dark:bg-slate-800/40 dark:border-slate-800 dark:text-teal-400">
            {memberNotice}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-4 font-medium">User</th>
                <th className="py-2.5 px-4 font-medium">Email</th>
                <th className="py-2.5 px-4 font-medium">Role</th>
                <th className="py-2.5 px-4 font-medium">Department / Branch</th>
                {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{m.displayName}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{m.email}</td>
                  <td className="py-3 px-4">
                    {isAdmin && m.uid !== org.ownerUid ? (
                      <select
                        aria-label={`Role for ${m.email}`}
                        value={m.role}
                        onChange={(e) =>
                          void onUpsertMember({
                            memberUid: m.uid,
                            email: m.email,
                            displayName: m.displayName,
                            role: e.target.value as RbacRole,
                            department: m.department,
                            branch: m.branch,
                            isNew: false,
                          })
                        }
                        className="px-2 py-1 text-xs font-mono border border-slate-200 rounded bg-white dark:bg-slate-800 dark:border-slate-700"
                      >
                        {RBAC_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-mono text-slate-800 dark:text-slate-200">{m.role}</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                    {m.department} · {m.branch}
                  </td>
                  {isAdmin && (
                    <td className="py-3 px-4 text-right">
                      {m.uid !== org.ownerUid ? (
                        <button
                          type="button"
                          onClick={() => void onRemoveMember(m.uid)}
                          className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      ) : (
                        <span className="text-[11px] font-mono text-slate-400">Owner</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pub/Sub Push Endpoint Reference */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2 dark:bg-slate-900 dark:border-slate-800">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Gmail Cloud Pub/Sub Push Configuration
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Configure your Google Cloud Pub/Sub push subscription endpoint to deliver Gmail watch notifications to:
        </p>
        <pre className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto">
          POST /api/v1/integrations/gmail/webhook
        </pre>
      </div>
    </div>
  );
};

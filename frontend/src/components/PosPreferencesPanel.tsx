import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getUsers } from '../services/api';
import { getPosPreferences, savePosPreferences } from '../services/posOperations';
import type { PosPreferences } from '../services/posOperations';
import {
  maxStockInactivityMinutes,
  stockInactivityUnit,
  stockInactivityUnits,
  type StockInactivityUnit,
} from '../services/stockReminderInterval';

export default function PosPreferencesPanel() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['pos-preferences'], queryFn: getPosPreferences });
  const users = useQuery({ queryKey: ['users'], queryFn: getUsers });
  const [form, setForm] = useState<PosPreferences>();
  const [inactivityUnit, setInactivityUnit] = useState<StockInactivityUnit>('days');
  useEffect(() => {
    if (query.data) {
      setForm({ ...query.data, notificationEmail: query.data.notificationEmail ?? '' });
      setInactivityUnit(stockInactivityUnit(query.data.inactivityMinutes));
    }
  }, [query.data]);
  const save = useMutation({
    mutationFn: savePosPreferences,
    onSuccess: async (value) => {
      client.setQueryData(['pos-preferences'], value);
      await client.invalidateQueries({ queryKey: ['organization'] });
    },
  });
  if (query.isPending) return <p>Loading reminder settings…</p>;
  if (!form) return <p role="alert">Reminder settings could not be loaded.</p>;
  return (
    <section className="panel-card operations-panel">
      <div className="settings-section-heading">
        <div>
          <h2>Notifications, sales summaries &amp; stock reminders</h2>
          <p>Choose how the store receives updates and when stock reminders appear.</p>
        </div>
      </div>
      <form
        className="record-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(form);
        }}
      >
        <label className="field-stack">
          <span>Business timezone</span>
          <input
            required
            value={form.timeZone}
            onChange={(e) => setForm({ ...form, timeZone: e.target.value })}
          />
        </label>
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={form.dailySummaryEnabled}
            onChange={(e) => setForm({ ...form, dailySummaryEnabled: e.target.checked })}
          />{' '}
          Automatic daily summary at 9:00 PM
        </label>
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={form.inAppEnabled || form.emailEnabled}
            disabled={form.emailEnabled}
            onChange={(e) => setForm({ ...form, inAppEnabled: e.target.checked })}
          />{' '}
          In-system daily summary
        </label>
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={form.emailEnabled}
            onChange={(e) =>
              setForm({
                ...form,
                emailEnabled: e.target.checked,
                inAppEnabled: e.target.checked || form.inAppEnabled,
              })
            }
          />{' '}
          Email a copy of system notifications
        </label>
        <label className="field-stack wide-field">
          <span>Notification recipient email</span>
          <input
            type="email"
            name="notificationEmail"
            autoComplete="email"
            maxLength={254}
            placeholder="notifications@yourcompany.com"
            value={form.notificationEmail ?? ''}
            onChange={(event) => setForm({ ...form, notificationEmail: event.target.value })}
          />
        </label>
        <fieldset className="wide-field settings-recipients">
          <legend>Summary recipients (defaults to administrators)</legend>
          {users.isError && (
            <p role="alert">Recipients could not be loaded. Existing selections are preserved.</p>
          )}
          {(users.data ?? [])
            .filter(
              (u) =>
                u.status === 'ACTIVE' &&
                u.permissionCodes.some((p) => ['admin:manage', 'reports:view'].includes(p)),
            )
            .map((u) => (
              <label className="recipient-option" key={u.id}>
                <input
                  type="checkbox"
                  checked={form.recipientIds.includes(u.id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      recipientIds: e.target.checked
                        ? [...form.recipientIds, u.id]
                        : form.recipientIds.filter((id) => id !== u.id),
                    })
                  }
                />{' '}
                {u.displayName} ({u.email})
              </label>
            ))}
        </fieldset>
        <label className="field-stack">
          <span>Stock inactivity reminder after</span>
          <input
            type="number"
            required
            min="1"
            step="1"
            max={Math.floor(
              maxStockInactivityMinutes / stockInactivityUnits[inactivityUnit].minutes,
            )}
            value={form.inactivityMinutes / stockInactivityUnits[inactivityUnit].minutes}
            onChange={(e) =>
              setForm({
                ...form,
                inactivityMinutes:
                  Number(e.target.value) * stockInactivityUnits[inactivityUnit].minutes,
              })
            }
          />
        </label>
        <label className="field-stack">
          <span>Stock inactivity reminder unit</span>
          <select
            value={inactivityUnit}
            onChange={(e) => {
              const next = e.target.value as StockInactivityUnit;
              const amount = form.inactivityMinutes / stockInactivityUnits[inactivityUnit].minutes;
              setInactivityUnit(next);
              setForm({ ...form, inactivityMinutes: amount * stockInactivityUnits[next].minutes });
            }}
          >
            {Object.entries(stockInactivityUnits).map(([unit, value]) => (
              <option key={unit} value={unit}>
                {value.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field-stack">
          <span>Long active stock-entry reminder (minutes)</span>
          <input
            type="number"
            required
            min="1"
            max="480"
            value={form.longEntryMinutes}
            onChange={(e) => setForm({ ...form, longEntryMinutes: Number(e.target.value) })}
          />
        </label>
        {save.error && (
          <p className="message-banner error wide-field" role="alert">
            {save.error.message}
          </p>
        )}
        {save.isSuccess && (
          <p className="wide-field" role="status">
            Reminder settings saved.
          </p>
        )}
        <button className="primary-action compact-action settings-save-reminders" disabled={save.isPending} type="submit">
          {save.isPending ? 'Saving…' : 'Save reminder settings'}
        </button>
      </form>
    </section>
  );
}

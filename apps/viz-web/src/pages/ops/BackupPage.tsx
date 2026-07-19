/**
 * Backup & Restore Drill (FR-OPS-002, §14) — BCP as a 4-minute live demo:
 * run a backup (manifest with sha256), then a restore drill with live step
 * progress over the drill-progress channel and a signed, printable report.
 */

import { useCallback, useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Modal from '@cloudscape-design/components/modal';
import ProgressBar from '@cloudscape-design/components/progress-bar';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { api, ApiError } from '../../api/client';
import { liveBus } from '../../state/live';

interface BackupManifest {
  file: string;
  created_at: string;
  sha256: string;
  size_bytes: number;
  counts: Record<string, number>;
}

interface DrillStep {
  name: string;
  ok: boolean;
  detail: string;
}

interface DrillReport {
  drill_id: string;
  backup_file: string;
  started: string;
  finished: string;
  steps: DrillStep[];
  result: 'PASS' | 'FAIL';
  signed: string;
}

interface DrillProgress {
  drill_id: string;
  step: number;
  total: number;
  name: string;
  ok: boolean;
  detail: string;
}

const ist = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export default function BackupPage(): JSX.Element {
  const [backups, setBackups] = useState<BackupManifest[]>([]);
  const [drills, setDrills] = useState<DrillReport[]>([]);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [drillBusy, setDrillBusy] = useState(false);
  const [progress, setProgress] = useState<DrillProgress[]>([]);
  const [report, setReport] = useState<DrillReport | null>(null);

  const load = useCallback(() => {
    api.get<{ items: BackupManifest[] }>('/api/v1/ops/backups').then((r) => setBackups(r.items)).catch(() => undefined);
    api.get<{ items: DrillReport[] }>('/api/v1/ops/drills').then((r) => setDrills(r.items)).catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const off = liveBus.on('drill-progress', (payload) => {
      const p = payload as DrillProgress;
      setProgress((prev) => [...prev.filter((x) => x.step !== p.step || x.drill_id !== p.drill_id), p].sort((a, b) => a.step - b.step));
    });
    return off;
  }, [load]);

  function fail(header: string, e: unknown): void {
    const msg = e instanceof ApiError ? e.message : 'request failed';
    setFlash([{
      type: 'error',
      dismissible: true,
      onDismiss: () => setFlash([]),
      id: 'ops-err',
      header,
      content: e instanceof ApiError && e.statusCode === 403 ? `${msg} Switch role to Platform Admin in the top navigation.` : msg,
    }]);
  }

  async function runBackup(): Promise<void> {
    setBackupBusy(true);
    try {
      const m = await api.post<BackupManifest>('/api/v1/ops/backup');
      setFlash([{
        type: 'success',
        dismissible: true,
        onDismiss: () => setFlash([]),
        id: 'bk-ok',
        header: 'Backup complete',
        content: `${m.file} — sha256 ${m.sha256.slice(0, 16)}…, ${(m.size_bytes / 1024).toFixed(0)} KB, ${m.counts.entities} entities`,
      }]);
      load();
    } catch (e) {
      fail('Backup failed', e);
    } finally {
      setBackupBusy(false);
    }
  }

  async function runDrill(): Promise<void> {
    setDrillBusy(true);
    setProgress([]);
    try {
      const r = await api.post<DrillReport>('/api/v1/ops/restore-drill');
      setReport(r);
      load();
    } catch (e) {
      fail('Restore drill failed to start', e);
    } finally {
      setDrillBusy(false);
    }
  }

  const latestProgress = progress[progress.length - 1];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="make backup → snapshot with sha256 manifest; make restore-drill → parallel restore with five smoke assertions and a signed report. Business continuity demonstrated live, not asserted."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button loading={backupBusy} onClick={() => void runBackup()}>Run backup</Button>
              <Button variant="primary" loading={drillBusy} disabled={!backups.length} onClick={() => void runDrill()}>
                Run restore drill
              </Button>
            </SpaceBetween>
          }
        >
          Backup & Restore Drill
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />
        <Alert type="info">Backup and drill require the Platform Admin role; both actions are audited. The drill restores into a parallel in-memory set — the live workspace is never touched.</Alert>

        {drillBusy || progress.length ? (
          <Container header={<Header variant="h2">Drill progress — live over the drill-progress channel</Header>}>
            <SpaceBetween size="m">
              <ProgressBar
                value={latestProgress ? Math.round((latestProgress.step / latestProgress.total) * 100) : 0}
                label="Restore drill"
                description={latestProgress ? `${latestProgress.step}/${latestProgress.total} — ${latestProgress.name}` : 'starting…'}
                status={drillBusy ? 'in-progress' : latestProgress && !latestProgress.ok ? 'error' : 'success'}
              />
              {progress.map((p) => (
                <div key={`${p.drill_id}-${p.step}`}>
                  {p.ok ? <StatusIndicator type="success">{p.name}</StatusIndicator> : <StatusIndicator type="error">{p.name}</StatusIndicator>}
                  <Box variant="small" color="text-body-secondary">{p.detail}</Box>
                </div>
              ))}
            </SpaceBetween>
          </Container>
        ) : null}

        <Table
          header={<Header variant="h2" counter={`(${backups.length})`}>Backups</Header>}
          items={backups}
          trackBy="file"
          columnDefinitions={[
            { id: 'file', header: 'File', cell: (b) => <Box variant="code">{b.file}</Box> },
            { id: 'created', header: 'Created (IST)', cell: (b) => ist(b.created_at) },
            { id: 'sha', header: 'sha256', cell: (b) => <Box variant="code" fontSize="body-s">{b.sha256.slice(0, 20)}…</Box> },
            { id: 'size', header: 'Size', cell: (b) => `${(b.size_bytes / 1024).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KB` },
            { id: 'counts', header: 'Contents', cell: (b) => `${b.counts.entities} entities · ${b.counts.relationships} relationships · ${b.counts.scenes} scenes` },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              No backups yet — run the first backup to enable the restore drill.
            </Box>
          }
        />

        <Table
          header={<Header variant="h2" counter={`(${drills.length})`}>Drill history</Header>}
          items={drills}
          trackBy="drill_id"
          columnDefinitions={[
            { id: 'id', header: 'Drill', cell: (d) => <Box variant="code">{d.drill_id}</Box> },
            { id: 'started', header: 'Started (IST)', cell: (d) => ist(d.started) },
            {
              id: 'result',
              header: 'Result',
              cell: (d) => (d.result === 'PASS' ? <StatusIndicator type="success">PASS</StatusIndicator> : <StatusIndicator type="error">FAIL</StatusIndicator>),
            },
            { id: 'signed', header: 'Signature', cell: (d) => <Box variant="code" fontSize="body-s">{d.signed.slice(0, 23)}…</Box> },
            { id: 'view', header: '', cell: (d) => <Button variant="inline-link" onClick={() => setReport(d)}>View report</Button> },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              No drills yet — run a restore drill to produce the first signed report.
            </Box>
          }
        />
      </SpaceBetween>

      <Modal
        visible={report !== null}
        onDismiss={() => setReport(null)}
        header="Signed restore-drill report"
        size="large"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => window.print()}>Print</Button>
              <Button variant="primary" onClick={() => setReport(null)}>Close</Button>
            </SpaceBetween>
          </Box>
        }
      >
        {report ? (
          <SpaceBetween size="m">
            <KeyValuePairs
              columns={2}
              items={[
                { label: 'Drill id', value: <Box variant="code">{report.drill_id}</Box> },
                { label: 'Backup file', value: <Box variant="code">{report.backup_file}</Box> },
                { label: 'Started (IST)', value: ist(report.started) },
                { label: 'Finished (IST)', value: ist(report.finished) },
                {
                  label: 'Result',
                  value: report.result === 'PASS' ? <StatusIndicator type="success">PASS</StatusIndicator> : <StatusIndicator type="error">FAIL</StatusIndicator>,
                },
                { label: 'Report signature', value: <Box variant="code" fontSize="body-s">{report.signed}</Box> },
              ]}
            />
            <Table
              variant="embedded"
              items={report.steps}
              trackBy="name"
              columnDefinitions={[
                {
                  id: 'ok',
                  header: 'Check',
                  cell: (s) => (s.ok ? <StatusIndicator type="success">{s.name}</StatusIndicator> : <StatusIndicator type="error">{s.name}</StatusIndicator>),
                },
                { id: 'detail', header: 'Detail', cell: (s) => s.detail },
              ]}
            />
            <Box variant="small" color="text-body-secondary">
              Signature is sha256 over the report body; the report file is persisted next to the backups and the drill is entered in the audit ledger.
            </Box>
          </SpaceBetween>
        ) : null}
      </Modal>
    </ContentLayout>
  );
}

/**
 * Benchmarks (§19, D1-1) — the credible multi-terabyte story: method cards for
 * runs (a) sustained ingest, (b) 100 GB backfill, (c) 1 TB query p95, measured
 * results when executed, and the red-team phrasing verbatim. No claims without numbers.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { api } from '../../api/client';

interface BenchMethod {
  run: string;
  name: string;
  target: string;
  harness: string;
  status: string;
}

interface BenchResponse {
  method: BenchMethod[];
  results: { runs?: { run: string; metric: string; value: string; environment: string; measured_at: string }[] } | null;
  honest_note: string;
}

export default function BenchPage(): JSX.Element {
  const [data, setData] = useState<BenchResponse | null>(null);

  useEffect(() => {
    api.get<BenchResponse>('/api/v1/ops/bench').then(setData).catch(() => undefined);
  }, []);

  const resultRows = data?.results?.runs ?? [];

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="We never claim to run multi-TB inside this demo. We show the architecture built for it, the benchmark harness, and measured numbers — method first, claims never.">
          Benchmarks
        </Header>
      }
    >
      <SpaceBetween size="l">
        <ColumnLayout columns={3}>
          {(data?.method ?? []).map((m) => (
            <Container key={m.run} header={<Header variant="h2" actions={<Badge color="blue">run ({m.run})</Badge>}>{m.name}</Header>}>
              <SpaceBetween size="s">
                <Box>{m.target}</Box>
                <Box variant="small" color="text-body-secondary">
                  Harness: <Box variant="code" display="inline">{m.harness}</Box>
                </Box>
                {m.status.startsWith('not yet') ? (
                  <StatusIndicator type="pending">{m.status}</StatusIndicator>
                ) : (
                  <StatusIndicator type="success">{m.status}</StatusIndicator>
                )}
              </SpaceBetween>
            </Container>
          ))}
        </ColumnLayout>

        <Table
          header={<Header variant="h2" counter={`(${resultRows.length})`} description="Populated from bench/RESULTS.json when the runs execute; empty is the honest state until then.">Measured results</Header>}
          items={resultRows}
          trackBy={(r) => `${r.run}-${r.metric}`}
          columnDefinitions={[
            { id: 'run', header: 'Run', cell: (r) => <Badge color="blue">({r.run})</Badge> },
            { id: 'metric', header: 'Metric', cell: (r) => r.metric },
            { id: 'value', header: 'Measured value', cell: (r) => <Box fontWeight="bold">{r.value}</Box> },
            { id: 'env', header: 'Environment', cell: (r) => r.environment },
            { id: 'at', header: 'Measured (IST)', cell: (r) => new Date(r.measured_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              Not yet executed — the benchmark runs before evaluation day and this table fills from <Box variant="code" display="inline">bench/RESULTS.json</Box>{' '}
              with environment, method, and numbers. Until then, no numbers are shown and none are claimed.
            </Box>
          }
        />

        <Container header={<Header variant="h2">The red-team answer, verbatim</Header>}>
          <Box fontSize="heading-s" color="text-body-secondary">
            <i>“{data?.honest_note ?? 'The demo rig is laptop-scale; the architecture and measured benchmarks are how we get to multi-TB — here is the method and the numbers.'}”</i>
          </Box>
        </Container>

        <Container header={<Header variant="h2">Harness</Header>}>
          <Box>
            The synthetic generator and run profiles live in <Box variant="code" display="inline">bench/</Box> (start with{' '}
            <Box variant="code" display="inline">bench/ingest-bench.ts</Box>). Run (c) executes once on rented hardware and produces{' '}
            <Box variant="code" display="inline">docs/BENCHMARK_REPORT.md</Box> — auto-generated with environment, method, results, and its own honesty note.
          </Box>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}

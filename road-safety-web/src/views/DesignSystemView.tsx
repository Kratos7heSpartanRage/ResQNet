import { useState } from 'react';
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  StatusPill,
  Stepper,
} from '../components/ui';
import { useUiStore } from '../store/uiStore';

const SWATCHES = [
  { name: 'Government Navy (Primary)', varName: '--color-primary', hex: '#1E3A8A' },
  { name: 'Emergency SOS Red', varName: '--color-sos', hex: '#C62828' },
  { name: 'Success Green', varName: '--color-success', hex: '#2E7D32' },
  { name: 'Warning Amber', varName: '--color-warning', hex: '#ED6C02' },
  { name: 'Info Blue', varName: '--color-info', hex: '#0277BD' },
  { name: 'Page Background', varName: '--color-bg', hex: '#F5F7FA' },
];

export default function DesignSystemView() {
  const [modalOpen, setModalOpen] = useState(false);
  const addToast = useUiStore((s) => s.addToast);

  return (
    <div className="space-y-8">
      <Breadcrumb items={[{ label: 'Home', to: '/' }, { label: 'Design System' }]} />

      <div>
        <h1 className="text-3xl font-extrabold text-[var(--color-text)]">
          ResQNet GIGW 3.0 Design System
        </h1>
        <p className="mt-1 text-base text-[var(--color-text-secondary)]">
          Standardized tokens, 4px spacing grid, WCAG 2.1 AA contrast, and reusable primitives.
        </p>
      </div>

      <Card className="space-y-4">
        <h2 className="text-xl font-bold">Color Tokens</h2>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {SWATCHES.map((sw) => (
            <div
              key={sw.name}
              className="rounded-[var(--radius-input)] border border-[var(--color-border)] p-3 text-xs"
            >
              <div
                className="mb-2 h-12 w-full rounded border border-[var(--color-border)]"
                style={{ backgroundColor: `var(${sw.varName})` }}
              />
              <p className="font-bold">{sw.name}</p>
              <p className="font-mono text-[var(--color-text-secondary)]">{sw.hex}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-xl font-bold">Buttons &amp; Status Pills</h2>
        <div className="flex flex-wrap gap-3">
          <Button variant="primary">Primary Action</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="danger">SOS / Critical</Button>
          <Button variant="ghost">Ghost</Button>
          <Button
            variant="secondary"
            onClick={() =>
              addToast({
                variant: 'info',
                title: 'Sample Toast',
                message: 'Non-blocking status notification',
              })
            }
          >
            Trigger Toast
          </Button>
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            Open Modal
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          <StatusPill label="AVAILABLE" />
          <StatusPill label="ALERTING" />
          <StatusPill label="DISPATCHED" />
          <StatusPill label="CRITICAL" />
          <StatusPill label="RESOLVED" />
          <StatusPill label="OFFLINE" />
        </div>
      </Card>

      <Modal open={modalOpen} title="Sample Accessible Modal" onClose={() => setModalOpen(false)}>
        <p className="text-sm text-[var(--color-text-secondary)]">
          Press Escape or click Close to dismiss.
        </p>
      </Modal>

      <Card className="space-y-4">
        <h2 className="text-xl font-bold">Stepper, Inputs &amp; Alerts</h2>
        <Stepper
          steps={[
            { id: '1', label: 'Reported' },
            { id: '2', label: 'Alert Sent' },
            { id: '3', label: 'Accepted' },
            { id: '4', label: 'En Route' },
            { id: '5', label: 'Arrived' },
            { id: '6', label: 'Resolved' },
          ]}
          activeStepId="3"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Vehicle Registration" placeholder="KA-01-EM-0001" />
          <Select label="Responder Role">
            <option value="AMBULANCE">AMBULANCE</option>
            <option value="PROFESSIONAL">PROFESSIONAL</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Alert variant="info" title="Informational">
            All grid zones above minimum threshold.
          </Alert>
          <Alert variant="warning" title="Understaffed Warning">
            Hebbal grid has dropped below 2 AVAILABLE units.
          </Alert>
        </div>
      </Card>

      <div className="grid gap-6 sm:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">Skeleton Loader</h2>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-24 w-full" />
        </Card>
        <EmptyState
          title="No Active Incidents"
          description="Control room queue is clear. New SOS events appear here automatically."
        />
      </div>
    </div>
  );
}

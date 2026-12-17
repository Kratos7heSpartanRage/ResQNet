import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { simStore } from '../src/mocks/simStore';
import ResponderView from '../src/views/ResponderView';

describe('Responder Console & Atomic 409 Race Handling', () => {
  it('accepts an alert, locks manual status, and progresses to RESOLVED', async () => {
    const user = userEvent.setup();
    simStore.createIncident({
      location: { latitude: 12.9176, longitude: 77.6238 },
      severityEstimate: 'HIGH',
      consentContactShare: true,
    });

    render(
      <MemoryRouter>
        <ResponderView />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: /Ambulance KA-01-EM-1081/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Accept Incident/i }));

    await waitFor(() => {
      expect(screen.getByText(/Active Dispatch Mission/i)).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'ON BREAK' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Mark EN ROUTE/i }));
    await waitFor(() => expect(screen.getByText('EN ROUTE')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Mark ARRIVED ON SCENE/i }));
    await waitFor(() => expect(screen.getByText('ARRIVED ON SCENE')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Mark TRANSPORTING/i }));
    await waitFor(() =>
      expect(screen.getAllByText('TRANSPORTING').length).toBeGreaterThanOrEqual(1),
    );

    await user.click(screen.getByRole('button', { name: /Mark RESOLVED/i }));
    await waitFor(() => {
      expect(screen.getByText(/Incident resolved/i)).toBeInTheDocument();
    });
  });

  it('auto-dismisses alert on incident.claimed when another unit wins race', async () => {
    const user = userEvent.setup();
    const created = simStore.createIncident({
      location: { latitude: 12.9176, longitude: 77.6238 },
      severityEstimate: 'HIGH',
      consentContactShare: true,
    });

    render(
      <MemoryRouter>
        <ResponderView />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: /Ambulance KA-01-EM-1081/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: /Simulate Rival Claim \(Test 409\)/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Another unit has already accepted this case/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(created.incidentId).toBeTruthy();
  });
});

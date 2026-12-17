import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OpsDashboardView from '../src/views/OpsDashboardView';

describe('Ops & H3 Grid Readiness Dashboard', () => {
  it('flags understaffed (<2) grids and switches to Model Optimization view', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <OpsDashboardView />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Coverage Alert: \d+ Grid Zone\(s\) Below Minimum 2 Available Ambulances/i),
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/Silk Board Junction/i)).toBeInTheDocument();
    expect(screen.getByText(/Hebbal Flyover/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Model Optimization/i }));

    await waitFor(() => {
      expect(screen.getByText(/Corridor ETA Prediction Models/i)).toBeInTheDocument();
      expect(screen.getByText(/Crash Severity Triage Classifiers/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Verify Units/i }));
    await waitFor(() => {
      expect(screen.getByText(/Responder Verification Queue/i)).toBeInTheDocument();
    });
  });
});

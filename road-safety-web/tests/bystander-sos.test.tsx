import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BystanderView } from '../src/views/BystanderView';

describe('Bystander Emergency SOS Flow', () => {
  it('triggers 1-tap SOS without login and submits optional quick-select triage chips', async () => {
    const user = userEvent.setup();
    render(<BystanderView />);

    const sosButton = screen.getByRole('button', { name: /Trigger Emergency SOS/i });
    await user.click(sosButton);

    await waitFor(() => {
      expect(screen.getByText(/SOS Live — Responders Alerted/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Victims Trapped/i }));
    await user.click(screen.getByRole('button', { name: /Unconscious Victim/i }));
    await user.click(screen.getByRole('button', { name: /Send Scene Details/i }));

    await waitFor(() => {
      expect(screen.getByText(/Triage severity updated to CRITICAL/i)).toBeInTheDocument();
    });
  });

  it('retries failed 3G media upload and succeeds without blocking SOS', async () => {
    const user = userEvent.setup();
    render(<BystanderView />);

    await user.click(screen.getByRole('button', { name: /Trigger Emergency SOS/i }));
    await waitFor(() => {
      expect(screen.getByText(/SOS Live — Responders Alerted/i)).toBeInTheDocument();
    });

    await user.click(screen.getByLabelText(/Simulate 3G network drop/i));

    const fileInput = screen.getByLabelText(/Upload Video \/ Photo/i);
    const mockFile = new File(['crash-clip'], 'dashcam.mp4', { type: 'video/mp4' });
    await user.upload(fileInput, mockFile);

    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /Retry Upload/i })).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    await user.click(screen.getByRole('button', { name: /Retry Upload/i }));

    await waitFor(
      () => {
        expect(screen.getByText(/UPLOADED/i)).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });
});

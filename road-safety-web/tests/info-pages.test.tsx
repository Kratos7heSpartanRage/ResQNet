import { describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Footer } from '../src/components/ui';
import {
  AccessibilityPage,
  HelpPage,
  PrivacyPage,
  TermsPage,
} from '../src/views/InfoPages';
import ResponderView from '../src/views/ResponderView';

describe('Government Info Pages & Responder Placeholder Inputs', () => {
  it('navigates across Help, Privacy, Terms, and Accessibility pages from Footer links', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/help']}>
        <Routes>
          <Route path="/help" element={<HelpPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/accessibility" element={<AccessibilityPage />} />
        </Routes>
        <Footer />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Help & Emergency Usage Guide/i)).toBeInTheDocument();
    expect(screen.getByText(/GIGW-HELP-01/i)).toBeInTheDocument();

    const footer = screen.getByRole('contentinfo');

    await user.click(within(footer).getByRole('link', { name: /Privacy Policy/i }));
    expect(screen.getByText(/Privacy & Data Protection Policy/i)).toBeInTheDocument();
    expect(screen.getByText(/Role-Based Data Visibility Matrix/i)).toBeInTheDocument();

    await user.click(within(footer).getByRole('link', { name: /Terms of Use/i }));
    expect(screen.getByText(/Terms of Use & Statutory Guidelines/i)).toBeInTheDocument();
    expect(screen.getByText(/Good Samaritan Cooperation/i)).toBeInTheDocument();

    await user.click(within(footer).getByRole('link', { name: /Accessibility Statement/i }));
    expect(
      screen.getByText(/Accessibility Statement \(GIGW 3.0 & WCAG 2.1 AA\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Keyboard Navigation Guide/i)).toBeInTheDocument();
  });

  it('keeps responder registration fields empty with muted example placeholders', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ResponderView />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /Register Unit/i }));

    const callsignInput = screen.getByLabelText(/Full Name \/ Unit Callsign/i) as HTMLInputElement;
    const phoneInput = screen.getByLabelText(/Phone Number/i) as HTMLInputElement;
    const licenseInput = screen.getByLabelText(/License \/ Certificate ID/i) as HTMLInputElement;
    const vehicleInput = screen.getByLabelText(/Ambulance Vehicle Number/i) as HTMLInputElement;

    expect(callsignInput.value).toBe('');
    expect(phoneInput.value).toBe('');
    expect(licenseInput.value).toBe('');
    expect(vehicleInput.value).toBe('');
    expect(licenseInput.placeholder).toContain('KA-ALS-1099');
    expect(vehicleInput.placeholder).toContain('KA-01-G-1099');
  });
});

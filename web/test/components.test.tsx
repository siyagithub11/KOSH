import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StateChip } from '../src/components/StateChip';
import { Switch } from '../src/components/Switch';
import { AuthProvider } from '../src/lib/auth';
import { ToastProvider } from '../src/components/Feedback';
import { AppRoutes } from '../src/main';

describe('StateChip', () => {
  it('always shows a word, not colour alone', () => {
    render(<StateChip state="needs_attention" />);
    expect(screen.getByText('Needs attention')).toBeInTheDocument();
  });
});

describe('Switch', () => {
  it('is a labelled switch that reports changes', () => {
    const changes: boolean[] = [];
    render(<Switch label="App usage time" hint="Minutes per app" checked={false} onChange={(v) => changes.push(v)} />);
    const sw = screen.getByRole('switch', { name: 'App usage time' });
    expect(sw).toHaveAccessibleDescription('Minutes per app');
    fireEvent.click(sw);
    expect(changes).toEqual([true]);
  });
  it('can be locked on', () => {
    render(<Switch label="Device health" checked disabled />);
    expect(screen.getByRole('switch', { name: 'Device health' })).toBeDisabled();
  });
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><ToastProvider><AppRoutes /></ToastProvider></AuthProvider>
    </MemoryRouter>,
  );
}
const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('routing guards', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends signed-out visitors to sign in', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(401, { error: { code: 'unauthorized', message: 'Sign in to continue.' } })));
    renderAt('/privacy');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('asks for the two-step code before showing data', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json(200, { user: { id: '1', email: 'a@x.in', displayName: 'A', mfaEnabled: true }, mfaPending: true })));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument();
  });

  it('shows the empty overview with a clear next step', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => url.endsWith('/auth/me')
      ? json(200, { user: { id: '1', email: 'a@x.in', displayName: 'Asha', mfaEnabled: false }, mfaPending: false })
      : json(200, { devices: [], alerts: [], integrations: [] })));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Add your first device' })).toBeInTheDocument();
    expect(screen.getByText(/Only you can see this data/)).toBeInTheDocument();
  });

  it('shows field errors from the server on sign-up', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => url.endsWith('/auth/me')
      ? json(401, { error: { code: 'unauthorized', message: 'x' } })
      : json(400, { error: { code: 'validation_failed', message: 'Some fields are invalid.', fields: [{ path: 'password', message: 'Use at least 12 characters' }] } })));
    renderAt('/signup');
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(screen.getByText('Use at least 12 characters')).toBeInTheDocument());
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
  });
});

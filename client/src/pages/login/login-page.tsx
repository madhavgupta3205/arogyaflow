import * as React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ApiError, errorMessage } from '@/api/client';
import { login } from '@/api/queries';
import { useAuth } from '@/auth/auth-context';
import { Notice } from '@/components/page-state';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useStaffT } from '@/i18n/use-staff-t';
import { roleHome } from '@/lib/auth';

// §11.1: email + password → JWT (8 h) → redirect by role. No hero, no marketing
// (arogya-ui §1); a plain form panel on the left of a desktop screen.

export default function LoginPage() {
  const t = useStaffT();
  const navigate = useNavigate();
  const { token, user, signIn } = useAuth();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [errors, setErrors] = React.useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    document.title = `${t('login.title')} · ${t('common.appName')}`;
  }, [t]);

  if (token && user) return <Navigate to={roleHome(user.role)} replace />;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!email.trim()) next.email = t('login.emailRequired');
    if (!password) next.password = t('login.passwordRequired');
    setErrors(next);
    setFormError(null);
    if (next.email || next.password) return;
    setBusy(true);
    try {
      const r = await login(email.trim(), password);
      signIn(r.token, r.user);
      void navigate(roleHome(r.user.role), { replace: true });
    } catch (err) {
      setFormError(
        err instanceof ApiError && (err.status === 401 || err.status === 400)
          ? t('login.invalid')
          : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex h-[52px] items-center border-b border-border bg-surface px-6">
        <span className="text-base font-semibold">{t('common.appName')}</span>
        <span className="ml-3 text-base text-muted-foreground">{t('common.hospitalName')}</span>
      </header>
      <main className="px-6 py-10">
        <section
          aria-labelledby="login-title"
          className="w-full max-w-[400px] rounded-lg border border-border bg-surface p-6"
        >
          <h1 id="login-title" className="text-title font-semibold">
            {t('login.title')}
          </h1>
          <p className="mt-1 text-base text-muted-foreground">{t('login.subtitle')}</p>
          <form className="mt-5 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
            {formError ? <Notice tone="error">{formError}</Notice> : null}
            <Field label={t('login.email')} error={errors.email}>
              <Input
                type="email"
                name="email"
                autoComplete="username"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label={t('login.password')} error={errors.password}>
              <Input
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Button type="submit" disabled={busy} className="self-start">
              {busy ? t('login.submitting') : t('login.submit')}
            </Button>
          </form>
        </section>
      </main>
    </div>
  );
}

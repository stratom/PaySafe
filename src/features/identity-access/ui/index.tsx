import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ArrowLeftRight, Store, UserRound, Plus, LogOut, ShieldCheck, Eye, EyeOff, ArrowRight, Users } from 'lucide-react';
import { Dialog, EmptyState, Badge } from '../../../ui/primitives';
import { api, useResource } from '../../../platform/api';
import { registrationError, roleLabels, type MerchantRole } from '../contracts';
import { useIdentity } from '../state';
import { PageTop } from '../../../ui/page-top';
export { IdentityContext, useIdentity, useIdentityProvider } from '../state';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const identity = useIdentity(); const navigate = useNavigate(); const [params] = useSearchParams();
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [visible, setVisible] = useState(false);
  const register = mode === 'register'; const next = params.get('next'); const destination = next && (next.startsWith('/join/') || /^\/business\/[a-z0-9-]+$/.test(next)) ? next : '/spaces';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget); const input = { name: String(values.get('name') ?? ''), email: String(values.get('email')).trim(), password: String(values.get('password')) };
    if (register) { const message = registrationError(input); if (message) { setError(message); return; } }
    setBusy(true); setError(''); try { await identity.authenticate(mode, input); navigate(destination, { replace: true }); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); }
  }
  const isDemo = identity.session?.user?.email === 'jose@gmail.com';
  return <div className="auth-layout"><aside className="auth-story"><Link to="/" className="brand"><span>Pay</span>Safe.</Link><div><span className="page-eyebrow">UN ESPACIO PARA CADA LADO DE TU NEGOCIO</span><h1>Tu cuenta. <br />Todos tus <br /><em>movimientos.</em></h1><p>Compra, cobra y administra tus comercios desde un solo lugar.</p><div className="auth-feature"><UserRound size={20} /><div><strong>Tu espacio personal</strong><span>Tus solicitudes y tu perfil, siempre contigo.</span></div></div><div className="auth-feature"><Store size={20} /><div><strong>Uno o varios comercios</strong><span>Elige dónde trabajar y cambia cuando lo necesites.</span></div></div></div><span className="auth-story-footer">PaySafe · Cobros más simples</span></aside><main className="auth-main"><span className="auth-top-note">{register ? '¿Ya tienes cuenta?' : '¿Primera vez por aquí?'} <Link to={`${register ? '/login' : '/register'}${next ? `?next=${encodeURIComponent(destination)}` : ''}`}>{register ? 'Inicia sesión' : 'Crea tu cuenta'}<ArrowUpRight size={13} /></Link></span><div className="auth-form-wrap"><span className="section-icon tone-pink"><ShieldCheck size={24} /></span><h1>{register ? 'Crea tu cuenta' : 'Bienvenido de nuevo'}<span className="heading-dot">.</span></h1><p>{register ? 'Empieza con tu espacio personal. Puedes agregar comercios cuando quieras.' : 'Entra a tu espacio personal o continúa con tu comercio.'}</p><form className="form-stack" onSubmit={(event) => void submit(event)}>{register && <label>Nombre completo<input name="name" autoComplete="name" required maxLength={80} placeholder="¿Cómo te llamas?" /></label>}<label>Correo electrónico<input name="email" type="email" autoComplete="email" required maxLength={254} placeholder="tu@correo.com" /></label><label>Contraseña<div className="password-field"><input name="password" type={visible ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : undefined} maxLength={128} placeholder={register ? 'Mínimo 12 caracteres' : 'Tu contraseña'} /><button type="button" aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>{error && <div className="form-error" role="alert">{error}</div>}<button className="button primary full" disabled={busy}>{busy ? 'Un momento…' : register ? 'Crear mi cuenta' : 'Iniciar sesión'}<ArrowRight size={16} /></button>
                {mode === 'login' && !isDemo && <button className="button secondary full" onClick={async () => { await fetch('/api/auth/demo-login', { method: 'POST' }).then(() => navigate('/', { replace: true })).catch((e) => console.error(e)); }}><span className="tone-pink">Entrar como Jose (Demo)</span></button>}
                {mode === 'login' && isDemo && <span className="muted">Ya estás en modo demo</span>}
                {mode === 'register' && <p className="muted">El modo demo está disponible solo para inicio de sesión.</p>}
                <p className="auth-bottom-note"><ShieldCheck size={14} />Tu contraseña no se guarda en este navegador.</p>
              </form></div></main></div>;
}
export function SpacesPage() {
  const identity = useIdentity(); const navigate = useNavigate(); const [create, setCreate] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const session = identity.session!;
  return <div className="lobby-page">
    <a className="skip-link" href="#lobby-content">Saltar al contenido</a>
    <header className="lobby-header">
      <Link className="brand" to="/spaces" aria-label="PaySafe inicio"><span>Pay</span>Safe.</Link>
      <div className="lobby-user">
        <span className="account-avatar" aria-hidden="true">{session.user.name.trim().slice(0, 1).toUpperCase()}</span>
        <span className="lobby-user-name">{session.user.name}</span>
        <button className="button secondary" onClick={() => { void identity.logout().catch((caught: Error) => setError(caught.message)); }}><LogOut size={15} />Cerrar sesión</button>
      </div>
    </header>
    <main id="lobby-content" tabIndex={-1}>
      <div className="lobby-welcome">
        <div className="page-eyebrow">BIENVENIDO A PAYSAFE</div>
        <h1>Hola, {session.user.name.trim().split(/\s+/)[0]}<span className="heading-dot">.</span></h1>
        <p>Elige tu cuenta o el comercio que quieres administrar.</p>
      </div>
      {error && !create && <div className="form-error" role="alert">{error}</div>}
      <div className="lobby-choices">
        <section className="lobby-businesses" aria-labelledby="lobby-business-title">
          <div className="lobby-section-heading">
            <h2 id="lobby-business-title">Mis comercios <span className="counter">{session.merchants.length}</span></h2>
            <button className="button secondary" onClick={() => setCreate(true)}><Plus size={15} />Agregar comercio</button>
          </div>
          <div className="lobby-business-grid">
            {session.merchants.map((merchant) => <button
              className="card lobby-card lobby-merchant-card"
              key={merchant.merchantId}
              aria-label={`Entrar a ${merchant.name}`}
              onClick={() => { identity.choose(merchant.merchantId); navigate('/merchant'); }}
            >
              <div className="lobby-card-top"><span className="lobby-card-icon tone-purple"><Store size={23} /></span><ArrowUpRight size={18} /></div>
              <h3>{merchant.name}</h3>
              <Badge tone={merchant.role === 'owner' ? 'pink' : 'purple'}>{roleLabels[merchant.role]}</Badge>
              <span className="lobby-card-action">Entrar al comercio <ArrowRight size={16} /></span>
            </button>)}
            {!session.merchants.length && <button className="card lobby-card lobby-add-card" aria-label="Agregar mi primer comercio" onClick={() => setCreate(true)}>
              <span className="lobby-card-icon tone-purple"><Plus size={23} /></span>
              <h3>Agrega tu primer comercio</h3>
              <p>Empieza a gestionar tus cobros.</p>
              <span className="lobby-card-action">Agregar comercio <ArrowRight size={16} /></span>
            </button>}
          </div>
        </section>
        <section className="lobby-account" aria-labelledby="lobby-account-title">
          <div className="lobby-section-heading"><h2 id="lobby-account-title">Para ti</h2></div>
          <Link className="card lobby-card lobby-account-card" to="/account" aria-label="Entrar a mi cuenta">
            <div className="lobby-card-top"><span className="lobby-card-icon tone-pink"><UserRound size={23} /></span><ArrowUpRight size={18} /></div>
            <h3>Mi cuenta</h3>
            <p>Consulta tus pagos, solicitudes y actividad.</p>
            <span className="lobby-card-action">Entrar a mi cuenta <ArrowRight size={16} /></span>
          </Link>
        </section>
      </div>
      <p className="lobby-hint"><ArrowLeftRight size={16} aria-hidden="true" />Puedes cambiar de cuenta o comercio cuando lo necesites.</p>
    </main>
    <footer className="lobby-footer"><span><b>PaySafe</b> · Tu cuenta y tus comercios, en un solo lugar.</span><span>MXN · México</span></footer>
    {create && <Dialog title="Agregar comercio" onClose={() => setCreate(false)}>
      <form className="form-stack" onSubmit={async (event) => { event.preventDefault(); const name = String(new FormData(event.currentTarget).get('name')); setBusy(true); setError(''); try { await identity.createMerchant(name); navigate('/merchant'); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } }}>
        <p className="muted">Serás propietario de este comercio. Sus cobros, equipo y configuración se administran por separado.</p>
        <label>Nombre del comercio<input name="name" required maxLength={80} autoComplete="organization" /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="button primary" disabled={busy}>{busy ? 'Creando…' : 'Crear comercio'}</button>
      </form>
    </Dialog>}
  </div>;
}

export function PersonalSettingsPage() {
  const identity = useIdentity();
  return <><PageTop title="Configuración." /><div className="settings-layout personal-settings-layout"><aside className="card settings-nav"><span className="personal-settings-current"><UserRound size={18} />Mi perfil</span><div className="settings-business"><span className="account-avatar">{identity.session!.user.name.slice(0, 1).toUpperCase()}</span><div><strong>{identity.session!.user.name}</strong><span>Cuenta personal</span></div></div><p className="personal-settings-note">Tus comercios conservan su propia configuración.</p></aside><ProfilePage /></div></>;
}

export function ProfilePage() {
  const identity = useIdentity(); const [name, setName] = useState(identity.session!.user.name); const [message, setMessage] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  return <section className="card settings-panel"><div className="section-heading"><span className="section-icon tone-pink"><UserRound size={22} /></span><div><h2>Mi perfil</h2><p>Tu identidad personal se comparte entre tus espacios.</p></div></div><form className="form-stack" onSubmit={async (event) => { event.preventDefault(); setBusy(true); setError(''); setMessage(''); try { await identity.saveProfile(name); setMessage('Perfil actualizado.'); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } }}><label>Nombre completo<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} /></label><label>Correo electrónico<input value={identity.session!.user.email} readOnly /></label><p className="muted">La verificación y recuperación por correo se habilitarán cuando se configure el servicio de correo.</p>{error && <div className="form-error" role="alert">{error}</div>}{message && <div className="inline-success" role="status">{message}</div>}<button className="button primary" disabled={busy || name.trim() === identity.session!.user.name}>Guardar perfil</button></form></section>;
}

interface Member { id: string; name: string; email: string; role: MerchantRole }
export function TeamPage({ merchantId }: { merchantId: string }) {
  const resource = useResource<Member[]>(`/api/merchants/${merchantId}/members`, []); const [invite, setInvite] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  return <><PageTop title="Equipo." /><div className="settings-layout"><section className="card settings-panel"><h2>Invitar integrante</h2><p className="muted">El enlace es personal, vence en 48 horas y solo se puede aceptar una vez con la cuenta indicada.</p><form className="form-stack" onSubmit={async (event) => { event.preventDefault(); const values = new FormData(event.currentTarget); setBusy(true); setError(''); setInvite(''); try { const result = await api<{ token: string }>(`/api/merchants/${merchantId}/invitations`, 'POST', { email: values.get('email'), role: values.get('role') }); setInvite(`${window.location.origin}/join/${result.token}`); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } }}><label>Correo del integrante<input name="email" type="email" required /></label><label>Rol<select name="role"><option value="operator">Colaborador · cobros y WhatsApp</option><option value="admin">Administrador · también configuración</option></select></label><button className="button primary" disabled={busy}>Crear invitación</button></form>{invite && <div className="note-panel"><label className="full">Enlace de invitación<input readOnly value={invite} onFocus={(event) => event.target.select()} /><small>Compártelo directamente con la persona indicada. No se ha enviado un correo.</small></label></div>}{error && <div className="form-error" role="alert">{error}</div>}</section><section className="card settings-panel"><h2>Integrantes del comercio</h2>{resource.error && <div className="form-error" role="alert">{resource.error}</div>}{resource.loading ? <p className="muted">Cargando integrantes…</p> : resource.value.map((member) => <div className="member-row" key={member.id}><div><strong>{member.name}</strong><span>{member.email}</span></div><Badge tone="purple">{roleLabels[member.role]}</Badge>{member.role !== 'owner' && <button className="button-plain danger-text" onClick={async () => { try { await api(`/api/merchants/${merchantId}/members/${member.id}`, 'DELETE', {}); resource.reload(); } catch (caught) { setError((caught as Error).message); } }}>Retirar acceso</button>}</div>)}</section></div></>;
}

export function InvitationPage({ token }: { token: string }) {
  const identity = useIdentity(); const navigate = useNavigate(); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  return <div className="public-page"><Link className="brand" to="/spaces"><span>Pay</span>Safe.</Link><section className="card public-card"><span className="space-icon tone-purple"><Users size={26} /></span><h1>Invitación a un comercio</h1><p>Acepta con la cuenta a la que se dirigió la invitación.</p>{identity.session ? <><p>{identity.session.user.email}</p><button className="button primary full" disabled={busy} onClick={async () => { setBusy(true); try { await identity.accept(token); navigate('/merchant'); } catch (caught) { setError((caught as Error).message); } finally { setBusy(false); } }}>Aceptar invitación</button></> : <><Link className="button primary full" to={`/login?next=${encodeURIComponent(`/join/${token}`)}`}>Iniciar sesión</Link><Link className="button secondary full" to={`/register?next=${encodeURIComponent(`/join/${token}`)}`}>Crear cuenta</Link></>}{error && <div className="form-error" role="alert">{error}</div>}<Link className="button-plain" to="/spaces">Volver a mis espacios</Link></section></div>;
}

export function AccessDenied() { return <EmptyState title="Acceso restringido" action={<Link className="button secondary" to="/merchant">Volver a Cobros</Link>}>Tu rol no permite utilizar esta sección.</EmptyState>; }

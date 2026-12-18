import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectIsAuthenticated, selectUser } from '../store/authSlice';
import api from '../api/client';
import './Team.css';

export default function StaffInvite() {
  const authenticated = useSelector(selectIsAuthenticated);
  const user = useSelector(selectUser);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const destination = `/team/invite#token=${token}`;
  const remember = () => { if (valid) sessionStorage.setItem('staff_invitation', destination); };
  const accept = async () => {
    setBusy(true); setError('');
    try {
      await api.post('/staff/invitations/accept', { token });
      sessionStorage.removeItem('staff_invitation');
      navigate('/team', { replace: true });
    } catch (e) { setError(e.response?.data?.error || 'Could not accept the invitation. Please try again.'); }
    finally { setBusy(false); }
  };
  return <div className="staff-site"><div className="staff-main"><section className="staff-empty">
    <h1>Join the HustleSpace team</h1>
    <p>This invitation gives you access to the private staff workspace.</p>
    {!valid ? <p role="alert">This invitation link is incomplete. Ask your administrator for a new link.</p> : <>
      <p>Invitations expire after seven days and can be used once. Email invitations must be accepted with the same verified email address.</p>
      {error && <p role="alert">{error}</p>}
      {!authenticated ? <><Link to="/login" state={{ from: destination }} onClick={remember}>Sign in to accept</Link><Link to="/register" onClick={remember}>Create an account</Link></> : <>
        <p>Signed in as {user?.email || user?.username || 'your account'}</p>
        <button className="staff-primary" disabled={busy} onClick={accept}>{busy ? 'Joining…' : 'Accept invitation'}</button>
        {!user?.emailVerified && <Link to="/verify-code" state={{ email: user?.email, returnTo: destination }} onClick={remember}>Verify your email</Link>}
        <Link to="/team">Open staff workspace</Link>
      </>}
    </>}
  </section></div></div>;
}

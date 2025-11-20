import { useState } from 'react';
import { useRouter } from 'next/router';
import { requestEmailToken, verifyEmailCode, setToken } from '../lib/auth.js';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('email');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [devCode, setDevCode] = useState('');

  async function handleRequestToken(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result = await requestEmailToken(email);
      if (result.success) {
        setStep('verify');
        if (result.code) setDevCode(result.code);
      } else {
        setError(result.error || 'Failed to send code');
      }
    } catch (err) {
      setError(err.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result = await verifyEmailCode(email, code);
      if (result.success && result.token) {
        setToken(result.token);
        router.push('/');
      } else {
        setError(result.error || 'Verification failed');
      }
    } catch (err) {
      setError(err.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-slate-950">
      <div className="glass rounded-2xl p-8 max-w-md w-full">
        <h1 className="text-2xl font-bold mb-6 text-center bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent">
          Login
        </h1>
        {step === 'email' ? (
          <form onSubmit={handleRequestToken} className="space-y-4">
            <div>
              <label className="block text-sm text-slate-300 mb-2">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl bg-slate-900/60 border border-slate-700 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/30 outline-none p-3"
                placeholder="your@email.com"
                required
              />
            </div>
            {error && <div className="text-red-300 text-sm">{error}</div>}
            <button
              type="submit"
              disabled={loading}
              className="w-full px-5 py-3 rounded-xl font-semibold bg-primary-600 hover:bg-primary-500 disabled:opacity-60 transition-colors"
            >
              {loading ? 'Sending...' : 'Send Verification Code'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label className="block text-sm text-slate-300 mb-2">Verification Code</label>
              {devCode && (
                <div className="mb-2 p-2 bg-primary-900/30 rounded text-xs text-primary-200">
                  Dev Code: {devCode}
                </div>
              )}
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-xl bg-slate-900/60 border border-slate-700 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/30 outline-none p-3"
                placeholder="Enter 6-digit code"
                required
              />
            </div>
            {error && <div className="text-red-300 text-sm">{error}</div>}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep('email')}
                className="px-5 py-3 rounded-xl font-semibold bg-slate-700 hover:bg-slate-600 transition-colors"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 px-5 py-3 rounded-xl font-semibold bg-primary-600 hover:bg-primary-500 disabled:opacity-60 transition-colors"
              >
                {loading ? 'Verifying...' : 'Verify'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}


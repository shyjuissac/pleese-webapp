import { ShieldCheck, Lock, AlertCircle, ChefHat } from 'lucide-react';
import { useAuth } from '../lib/auth';

interface Props {
  needsOwnerSetup: boolean;
}

/**
 * Shown when a user is signed in but has no workspace membership.
 * Business data is inaccessible until ownership is established or the user is invited.
 */
export default function AccessRequired({ needsOwnerSetup }: Props) {
  const { user, signOut } = useAuth();

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-xl bg-rose-500 flex items-center justify-center">
              <ChefHat size={22} className="text-white" />
            </div>
            <span className="text-xl font-bold text-slate-900">Pleese</span>
          </div>
          <p className="text-sm text-slate-500">Product Platform</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          <div className="flex items-start gap-3 mb-4">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${needsOwnerSetup ? 'bg-amber-100' : 'bg-slate-100'}`}>
              {needsOwnerSetup ? <AlertCircle size={20} className="text-amber-600" /> : <Lock size={20} className="text-slate-500" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {needsOwnerSetup ? 'Workspace ownership not yet set' : 'No workspace access'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Signed in as {user?.email}
              </p>
            </div>
          </div>

          {needsOwnerSetup ? (
            <div className="space-y-3 text-sm text-slate-600">
              <p>
                This Pleese workspace has existing business data, but no owner has been assigned yet.
                Ownership must be established through a controlled setup — it is not claimed automatically
                by signing up.
              </p>
              <p>
                Please contact the platform administrator to assign ownership to a verified email address.
                Until ownership is established, the business data remains protected and inaccessible.
              </p>
            </div>
          ) : (
            <div className="space-y-3 text-sm text-slate-600">
              <p>
                You are signed in, but you are not a member of this Pleese workspace.
                Ask the workspace owner to invite you, or contact support if you believe
                this is your business.
              </p>
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck size={14} />
            <span>Existing business data is protected and has not been deleted or moved.</span>
          </div>

          <button
            onClick={() => signOut()}
            className="mt-4 w-full h-10 rounded-lg text-sm font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

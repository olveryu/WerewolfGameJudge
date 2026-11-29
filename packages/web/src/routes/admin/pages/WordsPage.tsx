/** The word library is one unified page per game. Old `?section=` links
 * redirect to it; the agents workspace lives at `/admin/agents/:game`. */
import { isGameWordGame } from '@game-judge/game-engine/product/wordSupply';
import { Navigate, useParams, useSearchParams } from 'react-router';

import { ButtonLink } from '@/components/Button';

import { UnifiedLibrary } from '../words/UnifiedLibrary';

/** Unknown game links fail explicitly rather than quietly selecting another inventory. */
export function WordsPage() {
  const { game } = useParams();
  const [parameters] = useSearchParams();
  if (!isGameWordGame(game))
    return (
      <div className="admin-content">
        <h1 className="admin-page-title">未知词库</h1>
        <ButtonLink to="/admin/words/fibking" replace>
          返回词库管理
        </ButtonLink>
      </div>
    );
  const section = parameters.get('section');
  if (section !== null) {
    const next = new URLSearchParams(parameters);
    next.delete('section');
    const query = next.toString();
    const suffix = query === '' ? '' : `?${query}`;
    if (section === 'agents') return <Navigate to={`/admin/agents/${game}${suffix}`} replace />;
    return <Navigate to={`/admin/words/${game}${suffix}`} replace />;
  }
  return <UnifiedLibrary key={game} game={game} />;
}

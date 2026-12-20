// The trainer's class desk: one extra screen in the teaching tools that opens the detailed views.
import { lt } from '../../learn/i18n.js';
import { group } from './kit.js';
import presence from './presence.js';
import rhythm from './rhythm.js';
import connections from './connections.js';
import assessment from './assessment.js';
import records from './records.js';
import rubrics from './rubrics.js';
import planning from './planning.js';
import materials from './materials.js';
import peer from './peer.js';
import bench from './bench.js';
import activities from './activities.js';

export default function classDesk(c) {
  const build = () =>
    group(
      [
        { id: 'presence', label: lt('Who is here'), build: () => presence(c) },
        { id: 'rhythm', label: lt('Rhythm'), build: () => rhythm(c) },
        { id: 'connections', label: lt('Connections'), build: () => connections(c) },
        { id: 'assessment', label: lt('Quizzes and polls'), build: () => assessment(c) },
        { id: 'records', label: lt('Records'), build: () => records(c) },
        { id: 'rubrics', label: lt('Rubrics'), build: () => rubrics(c) },
        { id: 'planning', label: lt('Plan and share'), build: () => planning(c) },
        { id: 'materials', label: lt('Materials'), build: () => materials(c) },
        { id: 'peer', label: lt('Peer review'), build: () => peer(c) },
        { id: 'bench', label: lt('Maths bench'), build: () => bench(c) },
        { id: 'activities', label: lt('Class activities'), build: () => activities(c) },
      ],
      {
        label: lt('Class desk'),
        prefix: 'desk-main',
      },
    );
  return [{ value: 'desk', label: lt('Class desk'), build }];
}

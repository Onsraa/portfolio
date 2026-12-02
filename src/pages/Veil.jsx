import './Veil.css';

// the soft edge of a scrolling box: what passes under it blurs a little, then fades into the paper.
// put it inside a positioned box, next to the scrolling element. edge: 'top' | 'bottom'
export default function Veil({ edge }) {
    return (
        <div className={`veil ${edge}`} aria-hidden="true">
            {[1, 2, 3, 4].map((n) => <div key={n} className={`b${n}`} />)}
        </div>
    );
}

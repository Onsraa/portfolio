import HiddenPage from './HiddenPage';
import projects from '../data/projects.json';
import './ProjectsPage.css';

// a ledger: number in the margin, the project, what it is, then year · tags · award
export default function ProjectsPage() {
    return (
        <HiddenPage title={projects.title}>
            <ol className="p-list">
                {projects.items.map((p, i) => (
                    <li key={p.number} className="p-row h-in" style={{ animationDelay: `${0.08 * i + 0.1}s` }}>
                        <span className="p-num">{p.number}</span>
                        <div className="p-body">
                            <h2>{p.link
                                ? <a className="h-link" href={p.link} target="_blank" rel="noopener noreferrer">{p.title.toLowerCase()}</a>
                                : p.title.toLowerCase()}</h2>
                            <p className="p-desc">{p.description}</p>
                            <p className="p-meta">
                                {[p.year, p.tags.join(', ').toLowerCase(), p.award?.toLowerCase()].filter(Boolean).join(' · ')}
                            </p>
                        </div>
                    </li>
                ))}
            </ol>
        </HiddenPage>
    );
}

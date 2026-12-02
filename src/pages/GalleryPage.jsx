import HiddenPage from './HiddenPage';
import gallery from '../data/gallery.json';
import './GalleryPage.css';

export default function GalleryPage() {
    return (
        <HiddenPage title={gallery.title}>
            <div className="g-grid">
                {gallery.items.map((item, i) => (
                    <figure key={i} className={`g-item g-${item.shape} h-in`} style={{ animationDelay: `${0.08 * i + 0.1}s` }}>
                        <div className="g-frame">
                            {item.src
                                ? <img src={item.src} alt={item.caption} loading="lazy" />
                                : <div className="g-empty" aria-hidden="true" />}
                        </div>
                        <figcaption>fig. {i + 1} — {item.caption}</figcaption>
                    </figure>
                ))}
            </div>
        </HiddenPage>
    );
}

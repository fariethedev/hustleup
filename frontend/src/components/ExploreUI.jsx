import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import ExploreNav from './ExploreNav';
import '../styles/discover.css';

/**
 * The Explore search bar: one tall field with the icon, a clear button once there is text,
 * and a "/" shortcut on keyboards. Typing filters the page as you go (the data hook debounces
 * the network side), Escape clears.
 */
export function ExploreSearch({ value = '', onChange, label = 'Search' }) {
  const inputRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) && !e.target?.isContentEditable) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <form role="search" className={`discover-search${value ? ' has-value' : ''}`} onSubmit={(e) => { e.preventDefault(); inputRef.current?.blur(); }}>
      <Search className="discover-search-icon" size={20} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); onChange(''); } }}
      />
      {value
        ? <button type="button" className="discover-search-clear" aria-label="Clear search" onClick={() => { onChange(''); inputRef.current?.focus(); }}><X size={16} aria-hidden="true" /></button>
        : <kbd className="discover-search-kbd" aria-hidden="true">/</kbd>}
    </form>
  );
}

export function ExploreShell({ title, description, filters, children, query, onQueryChange, searchLabel }) {
  return (
    <div className="discover-page">
      <div className="discover-container">
        <header className="discover-heading">
          <div><h1>{title}</h1><p>{description}</p></div>
          <Link to="/create" className="discover-button discover-sell">Add a listing</Link>
        </header>
        {onQueryChange && <ExploreSearch value={query} onChange={onQueryChange} label={searchLabel} />}
        <div className="discover-toolbar">
          <ExploreNav />
        </div>
        {filters && <div className="discover-filters">{filters}</div>}
        <div className="discover-content">{children}</div>
      </div>
    </div>
  );
}

export function ExploreSelect({ label, value, onChange, children, sort = false }) {
  const Icon = sort ? SlidersHorizontal : MapPin;
  return (
    <label className={`discover-select${value && value !== 'latest' ? ' is-filtered' : ''}`}>
      <Icon size={15} aria-hidden="true" />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
      <ChevronDown size={13} aria-hidden="true" />
    </label>
  );
}

export function ExploreChip({ active, onClick, children }) {
  return <button type="button" className={`discover-chip${active ? ' is-active' : ''}`} aria-pressed={!!active} onClick={onClick}>{children}</button>;
}

export function ExploreSection({ title, subtitle, to, children }) {
  return (
    <section className="discover-section">
      <div className="discover-section-heading">
        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        {to && <Link to={to} className="discover-text-link">View all</Link>}
      </div>
      {children}
    </section>
  );
}

export function ExploreEmpty({ title = 'Nothing here just yet', message = 'Try another search or give your filters a little more room.', onReset, error = false, action }) {
  return (
    <div className="discover-empty" role={error ? 'alert' : 'status'}>
      <Search size={28} aria-hidden="true" />
      <h2>{title}</h2><p>{message}</p>
      {onReset && <button type="button" className="discover-button discover-button-secondary" onClick={onReset}>{error ? 'Try again' : 'Clear filters'}</button>}
      {action}
    </div>
  );
}

// Callers key this component by filters so changing a collection resets its visible page.
export function ExploreResults({ items, renderItem, loading, error, onRetry, onReset, variant = 'products', emptyTitle, emptyMessage, emptyAction }) {
  const [limit, setLimit] = useState(24);
  if (loading) return (
    <div className={`discover-grid discover-grid-${variant}`} role="status" aria-label="Loading results" aria-busy="true">
      {Array.from({ length: variant === 'products' ? 8 : 6 }, (_, i) => <div key={i} className="discover-skeleton"><div /><span /><span /></div>)}
    </div>
  );
  if (error) return <ExploreEmpty error title="Couldn't load this collection" message="Please try again in a moment." onReset={onRetry} />;
  if (!items.length) return <ExploreEmpty title={emptyTitle} message={emptyMessage} onReset={onReset} action={emptyAction} />;
  return (
    <>
      <div className={`discover-grid discover-grid-${variant}`}>
        {items.slice(0, limit).map((item, i) => <div key={item.id} className="discover-grid-item">{renderItem(item, i)}</div>)}
      </div>
      {items.length > limit && <div className="discover-pagination"><button type="button" className="discover-button discover-button-secondary" onClick={() => setLimit((n) => n + 24)}>Show more <ChevronDown size={16} /></button><p>Showing {Math.min(limit, items.length)} of {items.length}</p></div>}
    </>
  );
}

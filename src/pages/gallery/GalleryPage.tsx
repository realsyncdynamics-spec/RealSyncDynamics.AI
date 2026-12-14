import { useEffect, useRef } from 'react';
import { mountGallery } from './mountGallery';
import './gallery.css';

export default function GalleryPage() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (root.current) return mountGallery(root.current);
  }, []);
  return <div ref={root} className="rs-gallery" />;
}

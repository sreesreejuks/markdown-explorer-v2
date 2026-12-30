import { useState } from 'react';
import { Github } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Props {
  onOpen: (url: string, ref: string) => Promise<void>;
  disabled?: boolean;
}

export default function GitHubImportDialog({ onOpen, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [ref, setRef] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog open={open} onOpenChange={next => { if (!loading) setOpen(next); }}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2" disabled={disabled} title="Open public GitHub repository" aria-label="Open public GitHub repository">
          <Github className="h-4 w-4" /><span className="hidden sm:inline">GitHub</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open public GitHub repository</DialogTitle>
          <DialogDescription>Browse Markdown files directly from GitHub. Read-only; no login, credentials or server uploads.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          setLoading(true); setError('');
          try { await onOpen(url, ref); setOpen(false); }
          catch (err) { setError(err instanceof Error ? err.message : 'Could not open repository.'); }
          finally { setLoading(false); }
        }}>
          <div className="space-y-1">
            <Label htmlFor="github-url">Repository URL</Label>
            <Input id="github-url" type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://github.com/owner/repository" disabled={loading} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="github-ref">Branch, tag or commit (optional)</Label>
            <Input id="github-ref" value={ref} onChange={e => setRef(e.target.value)} placeholder="Default branch" disabled={loading} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={loading || disabled}>{loading ? 'Opening repository…' : 'Open repository'}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

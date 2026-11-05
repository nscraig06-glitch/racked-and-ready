import { Link } from 'wouter';
import { LogoMark } from '@/components/kit';

export default function NotFound() {
  return (
    <div className="dimple-bg flex min-h-[100dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <LogoMark className="h-16 w-16" />
      <div className="font-mono text-6xl font-bold text-accent">404</div>
      <h1 className="font-display text-4xl font-extrabold">Empty slot</h1>
      <p className="max-w-sm text-lg text-muted-foreground">Nothing is racked at this address.</p>
      <Link href="/" className="inline-flex min-h-12 items-center rounded-xl bg-primary px-6 font-bold text-primary-foreground" data-testid="link-home">Back to the board</Link>
    </div>
  );
}

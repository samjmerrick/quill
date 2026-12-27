// The demo's mark, where the sync mark would be: it says where what's written is kept, and starts again.
import { Caret, External, Restore } from '../ui/icons';
import { confirmThen, openPopover } from '../ui/overlay';
import { GET_QUILL } from './demo';
import { startAgain } from './start';

export function DemoMark() {
  return (
    <button type="button" class="demo-mark" aria-haspopup="dialog" onClick={(e) => openPopover((close) => <About close={close} />, e.currentTarget)}>
      Demo<Caret size={10} />
    </button>
  );
}

function About({ close }: { close: () => void }) {
  const ask = () => confirmThen('Start again?', 'This clears everything you’ve written in the demo and brings back the sample notes.', 'Start again', startAgain);
  return (
    <div class="demo-about">
      <p><b>You’re trying Quill</b>What you write is kept in this browser only. Nobody else can see it.</p>
      <button type="button" class="menu-it line" onClick={ask}><span class="menu-ic"><Restore /></span><span class="menu-lbl">Start again</span></button>
      <a class="menu-it" href={GET_QUILL} target="_blank" rel="noopener" onClick={close}><span class="menu-ic"><External /></span><span class="menu-lbl">Get Quill</span></a>
    </div>
  );
}

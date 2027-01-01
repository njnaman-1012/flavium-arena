import { createRoot } from 'react-dom/client';
import { start } from './start';
import { App, Message } from './ui/App';
import './ui/style.css';
import { watchForUpdate } from './update';

const root = createRoot(document.getElementById('app')!);
let useNewVersion: (() => void) | null = null;
let show = () => {};

function openHere(insist: boolean): void {
  start(insist, () => {
    show = () => {};
    root.render(<Message title="Flavium Arena is open in another tab"
      text="It works in one tab at a time, so that nothing gets lost."
      button="Use it here" action={() => openHere(true)} />);
  }).then((app) => {
    if (app) {
      show = () => root.render(<App {...app} update={useNewVersion} />);
      show();
    }
  }).catch(() => {
    root.render(<Message title="Flavium Arena could not start"
      text="The storage of this browser cannot be used. In a private window, open the page in a
        normal one. Otherwise close the app and open it again."
      button="Try again" action={() => location.reload()} />);
  });
}

openHere(false);
watchForUpdate((useIt) => {
  useNewVersion = useIt;
  show();
});

import { tokenize } from '../lib/python.js';

export default function CodeText({ line }) {
  return (
    <span className="code-text">
      {tokenize(line).map((t, i) => (
        <span key={i} className={`tok-${t.type}`}>
          {t.text}
        </span>
      ))}
    </span>
  );
}

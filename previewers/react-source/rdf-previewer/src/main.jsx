import React from 'react';
import ReactDOM from 'react-dom/client';

import RDFPreviewer from './RDFPreviewer';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RDFPreviewer />
  </React.StrictMode>,
);

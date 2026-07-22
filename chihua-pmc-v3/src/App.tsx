import { useState } from 'react';
import DataManagementPage from './pages/DataManagementPage';
import QueryPage from './pages/QueryPage';
import './App.css';

type Page = 'data' | 'query';

function App() {
  const [currentPage, setCurrentPage] = useState<Page>('data');

  return (
    <div className="app">
      <header className="app-header">
        <h1>CHIHUA PMC AI COMMAND CENTER V3</h1>
        <p className="app-subtitle">祺驊 生管採購管理系統</p>
        <nav className="app-nav">
          <button
            className={currentPage === 'data' ? 'active' : ''}
            onClick={() => setCurrentPage('data')}
          >
            資料管理
          </button>
          <button
            className={currentPage === 'query' ? 'active' : ''}
            onClick={() => setCurrentPage('query')}
          >
            查詢驗證
          </button>
        </nav>
      </header>
      <main className="app-main">
        {currentPage === 'data' && <DataManagementPage />}
        {currentPage === 'query' && <QueryPage />}
      </main>
    </div>
  );
}

export default App;

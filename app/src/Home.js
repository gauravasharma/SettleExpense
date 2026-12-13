import React, { useState } from 'react';
import Friends from './Friends';
import Groups from './Groups';
import './Home.css';

const TABS = [
  { id: 'friends', label: 'Friends' },
  { id: 'groups', label: 'Groups' },
];

const Home = () => {
  const [activeTab, setActiveTab] = useState('friends');

  return (
    <main className="home">
      <div className="home-container">
        <div className="home-tabs" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`home-tab ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="home-panel" role="tabpanel">
          {activeTab === 'friends' && <Friends />}
          {activeTab === 'groups' && <Groups />}
        </div>
      </div>
    </main>
  );
};

export default Home;

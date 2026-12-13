import React, { useState } from 'react';
import Friends from './Friends';
import Groups from './Groups';
import Activity from './Activity';
import './Home.css';

const Icon = ({ children }) => (
  <svg className="home-tab-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

const TABS = [
  { id: 'friends', label: 'Friends', icon: <Icon><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></Icon> },
  { id: 'groups', label: 'Groups', icon: <Icon><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></Icon> },
  { id: 'activity', label: 'Activity', icon: <Icon><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></Icon> },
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
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
        <div className="home-panel" role="tabpanel">
          {activeTab === 'friends' && <Friends />}
          {activeTab === 'groups' && <Groups />}
          {activeTab === 'activity' && <Activity />}
        </div>
      </div>
    </main>
  );
};

export default Home;

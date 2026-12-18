import React, { useState, useRef, useEffect } from 'react';
import { notify } from './Notice';
import { useAuth } from './AuthContext';
import { useNavigate } from 'react-router-dom';
import NotificationBell from './NotificationBell';
import { CURRENCIES } from './currency';
import './Header.css';

const Header = () => {
  const { user, logout, currency, setCurrency } = useAuth();
  const navigate = useNavigate();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/');
    } catch (error) {
      console.error('Logout failed:', error);
      notify('Logout failed. Please try again.');
    }
  };

  const toggleDropdown = () => {
    setIsDropdownOpen(!isDropdownOpen);
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="header">
      <div className="header-brand">
        <div className="header-logo" aria-hidden>
          <svg viewBox="0 0 24 24"><path d="M7 7h11l-3-3M17 17H6l3 3" /></svg>
        </div>
        <h1 className="header-title">Settle<span>Expense</span></h1>
      </div>

      {user && (
        <div className="header-user-section" ref={dropdownRef}>
          <NotificationBell />
          <button
            className="header-avatar-btn"
            onClick={toggleDropdown}
            aria-haspopup="menu"
            aria-expanded={isDropdownOpen}
            aria-label="Account menu"
            title={user.email}
          >
            <img className="header-avatar" src={user.photoURL} alt={user.displayName} referrerPolicy="no-referrer" />
          </button>

          {isDropdownOpen && (
            <div className="header-dropdown" role="menu">
              <div className="header-dropdown-user-info">
                <div className="header-dropdown-user-name">{user.displayName}</div>
                <div className="header-dropdown-user-email">{user.email}</div>
              </div>
              <div className="header-dropdown-currency">
                <span className="header-dropdown-currency-label">Currency</span>
                <div className="header-currency-switch" role="radiogroup" aria-label="Currency">
                  {Object.values(CURRENCIES).map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      role="radio"
                      aria-checked={currency === c.code}
                      title={c.label}
                      className={`header-currency-opt ${currency === c.code ? 'active' : ''}`}
                      onClick={() => setCurrency(c.code)}
                    >
                      {c.symbol} {c.code}
                    </button>
                  ))}
                </div>
              </div>
              <button className="header-dropdown-logout-btn" onClick={handleLogout} role="menuitem">
                Sign out
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
};

export default Header;

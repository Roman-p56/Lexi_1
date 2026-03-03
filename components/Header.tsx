
import React from 'react';
import { LanguageLevel } from '../types';

interface HeaderProps {
  level: LanguageLevel;
  mode: string;
}

const Header: React.FC<HeaderProps> = ({ level, mode }) => {
  return (
    <header className="w-full px-8 py-4 flex justify-between items-center z-50">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-500/30">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-white">
            <path d="M7 10H7.01M17 10H17.01M12 14C12 14 11 16 9 16M12 14C12 14 13 16 15 16M21 12C21 16.9706 16.9706 21 12 21C7.02944 21 3 16.9706 3 12C3 7.02944 7.02944 3 12 3C16.9706 3 21 7.02944 21 12Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
        <div className="flex flex-col">
          <h1 className="text-2xl font-black text-white leading-none tracking-tight">Lexi</h1>
          <p className="text-[10px] text-blue-400 font-bold uppercase tracking-[0.2em] mt-1">{mode}</p>
        </div>
      </div>
      
      <div className="flex flex-col items-end">
        <span className="text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1">Academic Level</span>
        <div className="bg-slate-800/80 px-3 py-1 rounded-full border border-slate-700/50 flex items-center gap-2">
          <span className="text-xs font-black text-slate-200">
            {level === LanguageLevel.UNKNOWN ? 'Evaluating...' : level === 'A1' ? 'Beginner A1' : level === 'A2' ? 'Elementary A2' : level === 'B1' ? 'Intermediate B1' : level === 'B2' ? 'Advanced B2' : 'Expert C1'}
          </span>
        </div>
      </div>
    </header>
  );
};

export default Header;

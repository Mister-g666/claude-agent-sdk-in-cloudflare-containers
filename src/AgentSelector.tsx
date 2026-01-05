import { useState } from 'react';
import { X } from 'lucide-react';

export type AgentType = 'architecture' | 'fix-pr' | null;

interface AgentSelectorProps {
  agentType: AgentType;
  onSelect: (agentType: AgentType, params: AgentParams) => void;
  onClose: () => void;
  isOpen: boolean;
}

export interface AgentParams {
  agentType: AgentType;
  repoUrl?: string;
  repoBranch?: string;
  userFeedback?: string;
  architectureDetails?: {
    focusAreas?: string;
  };
}

export function AgentSelector({ agentType, onSelect, onClose, isOpen }: AgentSelectorProps) {
  const [repoUrl, setRepoUrl] = useState('');
  const [repoBranch, setRepoBranch] = useState('main');
  const [userFeedback, setUserFeedback] = useState('');
  const [focusAreas, setFocusAreas] = useState('');

  if (!isOpen || !agentType) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!repoUrl.trim()) {
      alert('Please enter a repository URL');
      return;
    }

    const params: AgentParams = {
      agentType: agentType,
      repoUrl: repoUrl.trim(),
      repoBranch: repoBranch.trim(),
    };

    if (agentType === 'architecture') {
      params.architectureDetails = {
        focusAreas: focusAreas.trim() || undefined,
      };
    } else if (agentType === 'fix-pr') {
      if (!userFeedback.trim()) {
        alert('Please enter feedback or fix requirements');
        return;
      }
      params.userFeedback = userFeedback.trim();
    }

    onSelect(agentType, params);
    resetForm();
  };

  const resetForm = () => {
    setRepoUrl('');
    setRepoBranch('main');
    setUserFeedback('');
    setFocusAreas('');
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white border border-gray-300 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex justify-between items-center px-4 py-3 border-b border-gray-300 bg-gray-100 sticky top-0 z-10">
          <h2 className="text-xs font-mono font-bold uppercase text-gray-900">
            Configure {agentType === 'architecture' ? 'Architecture' : 'Fix & PR'} Agent
          </h2>
          <button
            onClick={handleClose}
            className="text-gray-500 hover:text-gray-900 transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 pb-0 space-y-8 overflow-y-auto">
          {/* Common Fields */}
          <div className="space-y-6">
            <div className="p-4 border border-blue-200 bg-blue-50">
              <p className="text-[10px] font-mono font-bold uppercase text-blue-700 mb-1">
                ⚡ Triggers Skill
              </p>
              <p className="font-mono text-xs text-blue-900 font-bold uppercase">
                {agentType === 'architecture' ? 'codebase-architecture-analysis' : 'codebase-fix-and-pr'}
              </p>
            </div>

            <h3 className="text-xs font-mono font-bold uppercase text-gray-900">Repository Details</h3>
                
                <div>
                  <label className="block text-[10px] font-mono font-bold uppercase text-gray-500 mb-2">
                    Repository URL <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    placeholder="owner/repo or https://github.com/owner/repo"
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-400 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-mono font-bold uppercase text-gray-500 mb-2">
                    Branch (Optional)
                  </label>
                  <input
                    type="text"
                    value={repoBranch}
                    onChange={(e) => setRepoBranch(e.target.value)}
                    placeholder="main"
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-400 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors"
                  />
                </div>
              </div>

              {/* Architecture-specific fields */}
              {agentType === 'architecture' && (
                <div className="border-t border-gray-200 pt-8 space-y-6">
                  <h3 className="text-xs font-mono font-bold uppercase text-gray-900">Analysis Options</h3>
                  
                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase text-gray-500 mb-2">
                      Focus Areas (Optional)
                    </label>
                    <textarea
                      value={focusAreas}
                      onChange={(e) => setFocusAreas(e.target.value)}
                      placeholder="e.g., frontend components, database layer, API structure"
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-400 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors resize-none"
                      rows={3}
                    />
                  </div>
                </div>
              )}

              {/* Fix & PR-specific fields */}
              {agentType === 'fix-pr' && (
                <div className="border-t border-gray-200 pt-8 space-y-6">
                  <h3 className="text-xs font-mono font-bold uppercase text-gray-900">Fix Requirements</h3>
                  
                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase text-gray-500 mb-2">
                      User Feedback / Fix Description <span className="text-red-600">*</span>
                    </label>
                    <textarea
                      value={userFeedback}
                      onChange={(e) => setUserFeedback(e.target.value)}
                      placeholder="Describe the bug, feature request, or improvement needed..."
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-400 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors resize-none"
                      rows={4}
                    />
                  </div>
                </div>
              )}

          {/* Action Buttons */}
          <div className="flex justify-end space-x-3 px-6 py-4 border-t border-gray-200 sticky bottom-0 bg-white -mx-6 -mb-6">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs font-mono font-bold uppercase text-gray-600 border border-gray-300 hover:bg-gray-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2 bg-gray-900 text-white border border-gray-900 hover:bg-white hover:text-gray-900 transition-colors duration-200 font-mono text-xs font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              → Start Agent
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

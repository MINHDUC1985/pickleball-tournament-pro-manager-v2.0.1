
import React, { useState, useEffect, useRef, useMemo } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import { User, TournamentState, Player } from './types';

const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [tournaments, setTournaments] = useState<TournamentState[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [activeTournamentId, setActiveTournamentId] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const isInitialMount = useRef(true);

  // Filter tournaments based on user role
  const visibleTournaments = useMemo(() => {
    if (!user) return [];
    if (user.role === 'admin') return tournaments;
    if (user.role === 'manager') return tournaments.filter(t => t.createdBy === user.username);
    return tournaments; // Viewers see all
  }, [tournaments, user]);

  const activeTournament = visibleTournaments.find(t => t.id === activeTournamentId) || (visibleTournaments.length > 0 ? visibleTournaments[0] : null);

  const usersLoaded = useRef(false);
  const playersLoaded = useRef(false);
  const lastTournamentsRef = useRef<string>('');
  const lastUsersRef = useRef<string>('');
  const lastPlayersRef = useRef<string>('');

  // Fetch initial data
  useEffect(() => {
    fetch('/api/tournament')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setTournaments(data);
          lastTournamentsRef.current = JSON.stringify(data);
        }
      })
      .catch(err => console.error('Error fetching tournament data:', err));

    fetch('/api/users')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setUsers(data);
          lastUsersRef.current = JSON.stringify(data);
          usersLoaded.current = true;
        }
      })
      .catch(err => console.error('Error fetching users data:', err));

    fetch('/api/players')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setPlayers(data);
          lastPlayersRef.current = JSON.stringify(data);
          playersLoaded.current = true;
        }
      })
      .catch(err => console.error('Error fetching players data:', err));
  }, []);

  // WebSocket connection
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type === 'INIT') {
        setTournaments(message.data.tournaments);
        setUsers(message.data.users);
        setPlayers(message.data.players || []);
        lastTournamentsRef.current = JSON.stringify(message.data.tournaments);
        lastUsersRef.current = JSON.stringify(message.data.users);
        lastPlayersRef.current = JSON.stringify(message.data.players || []);
        usersLoaded.current = true;
        playersLoaded.current = true;
      } else if (message.type === 'UPDATE_TOURNAMENTS') {
        const newDataStr = JSON.stringify(message.data);
        if (newDataStr !== lastTournamentsRef.current) {
          setTournaments(message.data);
          lastTournamentsRef.current = newDataStr;
        }
      } else if (message.type === 'UPDATE_USERS') {
        const newDataStr = JSON.stringify(message.data);
        if (newDataStr !== lastUsersRef.current) {
          setUsers(message.data);
          lastUsersRef.current = newDataStr;
          usersLoaded.current = true;
        }
      } else if (message.type === 'UPDATE_PLAYERS') {
        const newDataStr = JSON.stringify(message.data);
        if (newDataStr !== lastPlayersRef.current) {
          setPlayers(message.data);
          lastPlayersRef.current = newDataStr;
          playersLoaded.current = true;
        }
      }
    };

    ws.onclose = () => {
      console.log('WebSocket disconnected. Retrying in 3s...');
    };

    return () => {
      ws.close();
    };
  }, []);

  // Sync to server when data changes (Admin/Manager only) with debounce
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    const currentDataStr = JSON.stringify(tournaments);
    if (user && (user.role === 'admin' || user.role === 'manager') && currentDataStr !== lastTournamentsRef.current) {
      const timeoutId = setTimeout(() => {
        fetch('/api/tournament', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: currentDataStr,
        })
        .then(() => {
          lastTournamentsRef.current = currentDataStr;
        })
        .catch(err => console.error('Error syncing tournament data:', err));
      }, 500); // 500ms debounce

      return () => clearTimeout(timeoutId);
    }
  }, [tournaments, user]);

  // Sync users to server
  useEffect(() => {
    const currentUsersStr = JSON.stringify(users);
    // Only sync if we have a user logged in AND we have successfully loaded the users list at least once
    // AND the data has actually changed from what we last received
    if (user && usersLoaded.current && users.length > 0 && currentUsersStr !== lastUsersRef.current) {
      const timeoutId = setTimeout(() => {
        fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: currentUsersStr,
        })
        .then(() => {
          lastUsersRef.current = currentUsersStr;
        })
        .catch(err => console.error('Error syncing users data:', err));
      }, 500);
      return () => clearTimeout(timeoutId);
    }
  }, [users, user]);

  // Sync players to server
  useEffect(() => {
    const currentPlayersStr = JSON.stringify(players);
    if (user && playersLoaded.current && currentPlayersStr !== lastPlayersRef.current) {
      const timeoutId = setTimeout(() => {
        fetch('/api/players', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: currentPlayersStr,
        })
        .then(() => {
          lastPlayersRef.current = currentPlayersStr;
        })
        .catch(err => console.error('Error syncing players data:', err));
      }, 500);
      return () => clearTimeout(timeoutId);
    }
  }, [players, user]);

  const handleLogout = () => {
    setUser(null);
  };

  const handleDeleteTournament = (id: string) => {
    const tournament = tournaments.find(t => t.id === id);
    if (!tournament) return;
    
    if (user?.role === 'admin' || tournament.createdBy === user?.username) {
      if (confirm(`Bạn có chắc chắn muốn xóa giải đấu "${tournament.name}"?`)) {
        setTournaments(prev => prev.filter(t => t.id !== id));
        if (activeTournamentId === id) {
          setActiveTournamentId(null);
        }
      }
    } else {
      alert('Bạn không có quyền xóa giải đấu này!');
    }
  };

  const setTournamentData = (data: TournamentState | null) => {
    if (!data) return;
    setTournaments(prev => {
      const index = prev.findIndex(t => t.id === data.id);
      if (index >= 0) {
        const next = [...prev];
        next[index] = data;
        return next;
      } else {
        // New tournament, assign creator
        const newTournament = { ...data, createdBy: user?.username || 'unknown' };
        return [...prev, newTournament];
      }
    });
    setActiveTournamentId(data.id);
  };

  if (!user) {
    return <Login onLogin={setUser} />;
  }

  return (
    <div className="h-full bg-slate-50">
      <Dashboard 
        user={user} 
        onLogout={handleLogout} 
        data={activeTournament}
        setData={setTournamentData}
        tournaments={visibleTournaments}
        activeTournamentId={activeTournamentId || (visibleTournaments.length > 0 ? visibleTournaments[0].id : null)}
        setActiveTournamentId={setActiveTournamentId}
        users={users}
        setUsers={setUsers}
        onUpdateUser={setUser}
        players={players}
        setPlayers={setPlayers}
        onDeleteTournament={handleDeleteTournament}
      />
    </div>
  );
};

export default App;

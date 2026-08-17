const SUITS = ['♠', '♥', '♦', '♣'];
const VALUES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]; // 11=J, 12=Q, 13=K, 14=A

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const value of VALUES) {
      deck.push({ suit, value, id: `${value}-${suit}` });
    }
  }
  // Fisher-Yates shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

class GameRoom {
  constructor(roomId) {
    this.roomId = roomId;
    this.players = []; // { id, name, hand: [], faceUp: [], faceDown: [] }
    this.deck = [];
    this.pile = [];
    this.discardPile = [];
    this.currentTurnIndex = 0;
    this.gameStarted = false;
    this.winner = null;
  }

  addPlayer(id, name) {
    if (this.players.length >= 5 || this.gameStarted) return false;
    this.players.push({
      id,
      name,
      hand: [],
      faceUp: [],
      faceDown: []
    });
    return true;
  }

  removePlayer(id) {
    this.players = this.players.filter(p => p.id !== id);
  }

  startGame() {
    if (this.players.length < 2) return false;
    this.deck = createDeck();
    this.pile = [];
    this.discardPile = [];
    this.gameStarted = true;
    this.currentTurnIndex = 0;

    // Deal: 3 face down, 3 face up, 3 hand cards
    for (let p of this.players) {
      p.faceDown = this.deck.splice(0, 3);
      p.faceUp = this.deck.splice(0, 3);
      p.hand = this.deck.splice(0, 3);
    }
    return true;
  }

  getEffectiveTopCard() {
    if (this.pile.length === 0) return null;
    // Card 3 is invisible: look underneath 3s for the active value
    for (let i = this.pile.length - 1; i >= 0; i--) {
      if (this.pile[i].value !== 3) {
        return this.pile[i];
      }
    }
    return null; // Entire pile is 3s
  }

  isValidPlay(card) {
    const top = this.getEffectiveTopCard();
    if (!top) return true; // Empty pile or only 3s played

    // 2 (Reset), 3 (Mirror/Invisible), 10 (Burn) can always be played
    if ([2, 3, 10].includes(card.value)) return true;

    // 7 rule: next card must be <= 7
    if (top.value === 7) {
      return card.value <= 7;
    }

    // Default rule: play card with equal or higher value
    return card.value >= top.value;
  }

  playCards(playerId, cardIds, cardSource = 'hand') {
    const playerIndex = this.players.findIndex(p => p.id === playerId);
    if (playerIndex !== this.currentTurnIndex) {
      return { success: false, message: "Not your turn." };
    }

    const player = this.players[playerIndex];

    // Verify source card availability
    let sourceCards;
    if (cardSource === 'hand' && player.hand.length > 0) sourceCards = player.hand;
    else if (cardSource === 'faceUp' && player.hand.length === 0 && player.faceUp.length > 0) sourceCards = player.faceUp;
    else if (cardSource === 'faceDown' && player.hand.length === 0 && player.faceUp.length === 0 && player.faceDown.length > 0) sourceCards = player.faceDown;
    else return { success: false, message: "Invalid card selection source." };

    // Find requested cards
    const cardsToPlay = sourceCards.filter(c => cardIds.includes(c.id));
    if (cardsToPlay.length === 0) return { success: false, message: "Cards not found." };

    // Blind play for face-down cards
    if (cardSource === 'faceDown') {
      const chosenCard = cardsToPlay[0];
      player.faceDown = player.faceDown.filter(c => c.id !== chosenCard.id);
      
      if (!this.isValidPlay(chosenCard)) {
        // Failed blind play: pick up entire pile + the played card
        this.pile.push(chosenCard);
        player.hand.push(...this.pile);
        this.pile = [];
        this.advanceTurn(1);
        return { success: true, message: `Blind play failed (${chosenCard.value}). Picked up the pile!` };
      }
    } else {
      // Validate all selected cards have matching values
      const firstVal = cardsToPlay[0].value;
      if (!cardsToPlay.every(c => c.value === firstVal)) {
        return { success: false, message: "Multi-plays must be identical card values." };
      }
      if (!this.isValidPlay(cardsToPlay[0])) {
        return { success: false, message: "Card value too low or invalid on top card." };
      }

      // Remove from player's hand/face-up
      if (cardSource === 'hand') {
        player.hand = player.hand.filter(c => !cardIds.includes(c.id));
      } else if (cardSource === 'faceUp') {
        player.faceUp = player.faceUp.filter(c => !cardIds.includes(c.id));
      }
    }

    // Push cards onto active pile
    this.pile.push(...cardsToPlay);

    // Replenish hand from draw deck to maintain 3 cards in hand
    while (player.hand.length < 3 && this.deck.length > 0) {
      player.hand.push(this.deck.pop());
    }

    // Check win condition
    if (player.hand.length === 0 && player.faceUp.length === 0 && player.faceDown.length === 0) {
      this.winner = player.name;
      return { success: true, message: `${player.name} finished all cards!` };
    }

    // Handle Power Cards & Turn Progression
    const playedVal = cardsToPlay[0].value;
    
    // Check 4-of-a-kind burn
    const isFourOfAKind = this.checkFourOfAKindBurn();

    if (playedVal === 10 || isFourOfAKind) {
      // Burn pile: player goes again
      this.discardPile.push(...this.pile);
      this.pile = [];
      return { success: true, message: "Pile burned! Take another turn." };
    } else if (playedVal === 8) {
      // 8 Skip: Advance 2 turns for single 8, 3 for pair of 8s, etc.
      const skips = cardsToPlay.length;
      this.advanceTurn(1 + skips);
    } else {
      // Standard turn progression
      this.advanceTurn(1);
    }

    return { success: true, message: "Play successful." };
  }

  pickUpPile(playerId) {
    const playerIndex = this.players.findIndex(p => p.id === playerId);
    if (playerIndex !== this.currentTurnIndex) return { success: false, message: "Not your turn." };
    if (this.pile.length === 0) return { success: false, message: "Pile is empty." };

    const player = this.players[playerIndex];
    player.hand.push(...this.pile);
    this.pile = [];
    this.advanceTurn(1);
    return { success: true, message: `${player.name} picked up the pile.` };
  }

  checkFourOfAKindBurn() {
    if (this.pile.length < 4) return false;
    const len = this.pile.length;
    const lastVal = this.pile[len - 1].value;
    return (
      this.pile[len - 2].value === lastVal &&
      this.pile[len - 3].value === lastVal &&
      this.pile[len - 4].value === lastVal
    );
  }

  advanceTurn(steps = 1) {
    this.currentTurnIndex = (this.currentTurnIndex + steps) % this.players.length;
  }

  getPublicState() {
    return {
      roomId: this.roomId,
      deckCount: this.deck.length,
      pile: this.pile,
      currentTurn: this.players[this.currentTurnIndex]?.name || null,
      currentTurnId: this.players[this.currentTurnIndex]?.id || null,
      winner: this.winner,
      players: this.players.map(p => ({
        id: p.id,
        name: p.name,
        handCount: p.hand.length,
        faceUp: p.faceUp,
        faceDownCount: p.faceDown.length
      }))
    };
  }
}

module.exports = { GameRoom };
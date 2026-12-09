#!/usr/bin/env python3
"""Smoke checks that the example strategies run on the legacy engine with mock data.

Can also be run directly as a script for a printed summary.
"""

import datetime

import pytest
from strategies.example_strategy import BuyAndHoldStrategy, MovingAverageStrategy, MomentumStrategy
from strategies.backtest_engine import BacktestEngine

def run_strategy(strategy_class, name):
    """Run a single strategy on mock data, print a summary, and return the result."""
    print(f"\n{'='*60}")
    print(f"Testing: {name}")
    print('='*60)
    
    strategy = strategy_class()
    engine = BacktestEngine(strategy, initial_cash=100000.0, use_mock_data=True)
    
    end_date = datetime.date.today()
    start_date = end_date - datetime.timedelta(days=30)
    
    result = engine.run(start_date, end_date, stock_codes=['AAPL', 'MSFT', 'GOOGL'])
    
    perf = result['performance']
    print(f"Strategy: {result['strategy_name']}")
    print(f"Trades: {len(result['trades'])}")
    print(f"Total Return: {perf['total_return']*100:.2f}%")
    print(f"Sharpe Ratio: {perf['sharpe']:.2f}")
    print(f"Max Drawdown: {perf['max_drawdown']*100:.2f}%")
    print("Run completed.")
    return result


@pytest.mark.parametrize(
    "strategy_class, name",
    [
        (BuyAndHoldStrategy, "Buy and Hold"),
        (MovingAverageStrategy, "Moving Average"),
        (MomentumStrategy, "Momentum"),
    ],
)
def test_example_strategy_runs_on_mock_data(strategy_class, name):
    result = run_strategy(strategy_class, name)
    perf = result["performance"]
    for key in ("total_return", "sharpe", "max_drawdown"):
        assert key in perf

if __name__ == '__main__':
    print("Testing Strategy System")
    print("="*60)
    
    run_strategy(BuyAndHoldStrategy, "Buy and Hold")
    run_strategy(MovingAverageStrategy, "Moving Average")
    run_strategy(MomentumStrategy, "Momentum")
    
    print("\n" + "="*60)
    print("All tests completed!")

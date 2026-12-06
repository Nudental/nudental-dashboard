import React from 'react';
import Icon from '../../../components/AppIcon';

const ScheduledProductionCard = ({ data }) => {
  const loading = data.state === 'loading';
  const variance = data.scheduledTotal - data.dailyGoalTotal;
  const isAhead = variance >= 0;
  const formatCurrency = value => new Intl.NumberFormat('en-US', {style:'currency', currency:'USD', maximumFractionDigits:0}).format(value);
  return (
    <div className="bg-card rounded-lg p-4 md:p-5 shadow-elevation-2 border border-border">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
            <Icon name="CalendarCheck" size={18} color="var(--color-primary)" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground font-medium">Scheduled Production</p>
            <p className="text-[10px] text-muted-foreground">Today's Huddle · Workflow Data</p>
          </div>
        </div>
        {data.state === 'ready' && data.status && <span className="text-xs capitalize">{data.status}</span>}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-2">
          <Icon name="Loader2" size={16} className="animate-spin text-muted-foreground" />
          <span className="text-xs text-muted-foreground">Loading...</span>
        </div>
      ) : data.state === 'absent' ? <p>No visible huddle today</p>
        : data.scheduledTotal == null ? <p>Scheduled production unavailable</p> : (
        <>
          <p className="text-2xl font-bold text-foreground mb-1">{formatCurrency(data?.scheduledTotal)}</p>
          {data?.dailyGoalTotal != null && (
            <div className={`flex items-center gap-1 text-xs font-semibold ${
              isAhead ? 'text-success' : 'text-destructive'
            }`}>
              <Icon name={isAhead ? 'TrendingUp' : 'TrendingDown'} size={12} />
              {isAhead ? '+' : ''}{formatCurrency(variance)} vs Daily Goal
            </div>
          )}
          {data?.dailyGoalTotal == null && (
            <p className="text-xs text-muted-foreground">Daily goal unavailable</p>
          )}
        </>
      )}
    </div>
  );
};

export default ScheduledProductionCard;

(* =====================================================================
   AutoLine 360 - GVL_Config
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors 1:1: packages/contracts/src/config.ts (CONTROL_PARAMS, LIMITS)
   and packages/contracts/src/layout.ts (LAYOUT, TIMING).
   Positions are SIMULATED cell geometry, not a real machine drawing.
   ===================================================================== *)

{attribute 'qualified_only'}
VAR_GLOBAL CONSTANT
    (* Task: the TS simulator scans every 20 ms. The PLC task cycle MUST be
       configured to the same value, or tScanCycle must be replaced by a
       measured cycle time before any comparison with simulator traces. *)
    tScanCycle              : TIME := T#20MS;

    (* Sequence *)
    tPrecheckMin            : TIME := T#600MS;
    tPrecheckTimeout        : TIME := T#3S;
    tBatchRunout            : TIME := T#1500MS;

    (* Supervision *)
    tEntryDwellLimit        : TIME := T#2500MS;
    tStallDetect            : TIME := T#1500MS;
    rStallSpeedRatio        : REAL := 0.2;
    rTravelWatchdogFactor   : REAL := 1.8;
    tTravelWatchdogMargin   : TIME := T#3S;
    tLaneExitTimeout        : TIME := T#3500MS;
    tHeartbeatTimeout       : TIME := T#1S;
    rStandstillSpeed        : REAL := 0.01;     (* m/s *)

    (* Diverters *)
    tDiverterFbTimeout      : TIME := T#600MS;
    tDiverterHold           : TIME := T#320MS;
    rDiverterLeadM          : REAL := 0.07;     (* fire this far before centreline *)

    (* Tracking windows and exit de-duplication *)
    rClassifyWindowM        : REAL := 0.25;
    rRejectWindowM          : REAL := 0.35;
    tExitLockout            : TIME := T#150MS;

    (* Manual *)
    tJogConveyorMax         : TIME := T#2S;
    rJogConveyorSpeed       : REAL := 0.12;     (* m/s *)
    tJogDiverter            : TIME := T#600MS;

    (* Layout (simulated cell, metres from belt start) *)
    rPeEntryX               : REAL := 0.6;
    rClassifyX              : REAL := 1.25;
    rDiverterAX             : REAL := 2.85;
    rDiverterBX             : REAL := 3.65;
    rPeRejectX              : REAL := 4.8;
    rConveyorEnd            : REAL := 5.0;
    rLaneLength             : REAL := 0.9;
    rProductLength          : REAL := 0.2;
    rEncoderPulsesPerM      : REAL := 1000.0;

    (* Parameter limits (FR-022). Out-of-range writes raise ALM-012. *)
    rSpeedMin               : REAL := 0.1;
    rSpeedMax               : REAL := 0.8;
    udiTargetMax            : UDINT := 100000;
    uiFeedIntervalMin       : UINT := 800;
    uiFeedIntervalMax       : UINT := 10000;
    uiLaneCapacityMin       : UINT := 1;
    uiLaneCapacityMax       : UINT := 500;

    (* FIFO size *)
    MAX_SLOTS               : USINT := 32;
END_VAR

{attribute 'qualified_only'}
VAR_GLOBAL PERSISTENT
    (* Accepted operator settings (validated copies of GVL_HMI requests). *)
    rSpeedSetpoint          : REAL := 0.45;
    udiTargetCount          : UDINT := 0;       (* 0 = unlimited *)
    uiFeedIntervalMs        : UINT := 1800;
    uiLaneCapacityA         : UINT := 60;
    uiLaneCapacityB         : UINT := 60;
    xLaneFullRulePause      : BOOL := FALSE;    (* FALSE = REROUTE_TO_REJECT *)
END_VAR

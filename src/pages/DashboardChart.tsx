import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type AttendancePoint = {
  date: string;
  day: string;
  attendance: number | null;
};

type LevelPoint = {
  level: string;
  count: number;
};

type DashboardChartProps =
  | { type: 'attendance'; data: AttendancePoint[] }
  | { type: 'level'; data: LevelPoint[] };

export default function DashboardChart(props: DashboardChartProps) {
  if (props.type === 'attendance') {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={props.data} margin={{ top: 10, right: 12, bottom: 0, left: -14 }}>
          <CartesianGrid stroke="#e9e3f0" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: '#61596b', fontSize: 11 }} />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(value: number) => `${value}%`}
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#61596b', fontSize: 10 }}
            width={44}
          />
          <Tooltip
            formatter={(value) => [typeof value === 'number' ? `${value}%` : 'No record', 'Attendance']}
            labelFormatter={(_label, payload) => payload[0]?.payload.date ?? ''}
            contentStyle={{ borderRadius: 10, borderColor: '#e7e1ef', fontFamily: 'Poppins, sans-serif' }}
          />
          <Line
            type="monotone"
            dataKey="attendance"
            stroke="#4B0082"
            strokeWidth={3}
            dot={{ r: 4, fill: '#4B0082', strokeWidth: 0 }}
            activeDot={{ r: 6 }}
          />
        </LineChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={props.data} margin={{ top: 10, right: 10, bottom: 0, left: -18 }}>
        <CartesianGrid stroke="#e9e3f0" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="level" tickLine={false} axisLine={false} tick={{ fill: '#61596b', fontSize: 10 }} />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={{ fill: '#61596b', fontSize: 10 }}
          width={38}
        />
        <Tooltip
          formatter={(value) => [value, 'Attendance']}
          contentStyle={{ borderRadius: 10, borderColor: '#e7e1ef', fontFamily: 'Poppins, sans-serif' }}
        />
        <Bar dataKey="count" fill="#4B0082" radius={[7, 7, 0, 0]} maxBarSize={38} />
      </BarChart>
    </ResponsiveContainer>
  );
}
